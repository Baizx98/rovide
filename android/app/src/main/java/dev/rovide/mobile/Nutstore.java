package dev.rovide.mobile;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import okhttp3.Credentials;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import org.json.JSONArray;
import org.json.JSONObject;

final class Nutstore {
    private static final String DIRECTORY = "https://dav.jianguoyun.com/dav/rovide/";
    private final OkHttpClient client = new OkHttpClient.Builder().followRedirects(false)
            .followSslRedirects(false).callTimeout(45, TimeUnit.SECONDS).build();
    interface Store {
        JSONObject read() throws Exception;
        void save(JSONObject state) throws Exception;
    }
    private final Store vault;
    private final String directory;
    private JSONObject local, cloud;
    private String auth, account, etag, phrase;
    private boolean exists;

    Nutstore(DeviceVault vault) { this(vault, DIRECTORY); }
    Nutstore(Store vault, String directory) { this.vault = vault; this.directory = directory; }

    private Response request(String method, String file, byte[] body, String condition) throws Exception {
        Request.Builder request = new Request.Builder().url(directory + file).header("Authorization", auth);
        if (condition != null) request.header(condition.equals("*") ? "If-None-Match" : "If-Match", condition);
        return client.newCall(request.method(method, body == null ? null :
                RequestBody.create(MediaType.parse("application/octet-stream"), body)).build()).execute();
    }

    private static byte[] data(Response response) throws Exception {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try (InputStream input = response.body().byteStream()) {
            byte[] buffer = new byte[8192];
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (output.size() + count > 64 * 1024 * 1024) throw new IllegalArgumentException("快照过大");
                output.write(buffer, 0, count);
            }
        }
        return output.toByteArray();
    }

    private static void check(Response response) {
        if (response.code() == 412) throw new IllegalStateException("云端已变更，请重新预览");
        if (!response.isSuccessful()) throw new IllegalStateException("坚果云请求失败 HTTP " + response.code());
    }

    static boolean validRevision(String tag) {
        // Nutstore may compare unquoted revisions literally. Preserve the server's bytes.
        return tag != null && (tag.matches("[a-zA-Z0-9._:+-][a-zA-Z0-9._:+=-]{0,511}") ||
                tag.matches("\"[!#-~]+\""));
    }

    static boolean equal(Object a, Object b) throws Exception {
        if (a instanceof JSONObject && b instanceof JSONObject) {
            JSONObject left = (JSONObject) a, right = (JSONObject) b;
            if (left.length() != right.length()) return false;
            for (Iterator<String> it = left.keys(); it.hasNext();) {
                String key = it.next();
                if (!right.has(key) || !equal(left.get(key), right.get(key))) return false;
            }
            return true;
        }
        if (a instanceof JSONArray && b instanceof JSONArray) {
            JSONArray left = (JSONArray) a, right = (JSONArray) b;
            if (left.length() != right.length()) return false;
            for (int i = 0; i < left.length(); i++) if (!equal(left.get(i), right.get(i))) return false;
            return true;
        }
        return java.util.Objects.equals(a, b);
    }

    static JSONObject merge(JSONObject state, JSONObject cloud, JSONObject choices) throws Exception {
        JSONObject base = state.getJSONObject("baseline"), local = state.getJSONObject("records");
        JSONObject remote = cloud.getJSONObject("records"), merged = new JSONObject();
        Set<String> deleted = new HashSet<>(), ids = new java.util.TreeSet<>();
        JSONArray tombstones = cloud.getJSONArray("deleted"), changes = new JSONArray();
        for (int i = 0; i < tombstones.length(); i++) deleted.add(tombstones.getString(i));
        for (JSONObject records : new JSONObject[]{base, local, remote})
            for (Iterator<String> it = records.keys(); it.hasNext();) ids.add(it.next());
        for (String id : ids) {
            JSONObject left = local.optJSONObject(id), right = remote.optJSONObject(id);
            JSONObject before = base.optJSONObject(id);
            JSONObject selected = left;
            if (!equal(left, right)) {
                boolean conflict = before == null ? (left != null && (right != null || deleted.contains(id)))
                        : !equal(left, before) && !equal(right, before);
                boolean upload = conflict ? "local".equals(choices.optString(id)) : !equal(before, left);
                selected = upload ? left : right;
                changes.put(new JSONObject().put("id", id).put("name", (left != null ? left : right).getString("name"))
                        .put("local",description(left)).put("cloud",description(right)).put("action", conflict ? "冲突" : selected == null ? (upload ? "删除云端" : "删除本地")
                                : upload ? "上传" : "下载"));
            }
            if (selected == null) deleted.add(id);
            else {
                merged.put(id, selected);
                deleted.remove(id);
            }
        }
        return new JSONObject().put("changes", changes).put("snapshot", new JSONObject()
                .put("version", 1).put("revision", UUID.randomUUID().toString()).put("records", merged)
                .put("deleted", new JSONArray(deleted)));
    }

    JSONObject historyBlob(JSONObject args) throws Exception {
        String username=args.getString("account").trim(), secret=args.getString("appPassword");
        if(username.isEmpty() || username.contains(":") || secret.isEmpty()) throw new IllegalArgumentException("请填写坚果云账号和应用密码");
        auth=Credentials.basic(username,secret,java.nio.charset.StandardCharsets.UTF_8);
        String file="history-v1.enc", tag=args.optString("revision"), body=args.optString("payload","");
        if (!body.isEmpty()) {
            if (!body.startsWith("RVH1.") || body.length()>1048576 || (!tag.isEmpty()&&!validRevision(tag)))
                throw new IllegalArgumentException("历史快照无效");
            try(Response response=request("PUT",file,body.getBytes(java.nio.charset.StandardCharsets.UTF_8),tag.isEmpty()?"*":tag)) {
                check(response);
            }
        }
        try(Response response=request("GET",file,null,null)){
            if(response.code()==404&&body.isEmpty())return new JSONObject().put("body","").put("revision","");
            check(response);
            String result=new String(data(response),java.nio.charset.StandardCharsets.UTF_8);
            if(result.isEmpty()||result.length()>1048576||(!body.isEmpty()&&!body.equals(result))||!validRevision(response.header("ETag")))
                throw new IllegalStateException("无法校验历史快照，请重新同步");
            return new JSONObject().put("body",result).put("revision",response.header("ETag"));
        } finally {auth=null;}
    }

    synchronized JSONObject previewDetails(JSONObject args) throws Exception {
        return new JSONObject().put("changes",preview(args)).put("cloudExists",exists);
    }

    private static Object description(JSONObject record) throws Exception {
        if(record==null)return JSONObject.NULL;
        JSONObject value=record.getJSONObject("value"),host=value.optJSONObject("host");
        String detail=host==null?value.optString("fingerprint",record.optString("name")):
            host.optString("username")+"@"+host.optString("target")+":"+host.optInt("port",22);
        return new JSONObject().put("detail",detail);
    }

    synchronized JSONArray preview(JSONObject args) throws Exception {
        clear();
        String username = args.getString("account").trim();
        String secret = args.getString("appPassword");
        String pass = args.getString("phrase");
        if (username.isEmpty() || username.contains(":") || secret.isEmpty() || pass.codePointCount(0,pass.length()) < 12)
            throw new IllegalArgumentException("请填写坚果云账号、应用密码和至少 12 个字符的加密口令");
        local = vault.read();
        account = username;
        auth = Credentials.basic(username, secret, java.nio.charset.StandardCharsets.UTF_8);
        if (!username.equals(local.optString("account"))) local.put("baseline", new JSONObject());
        try (Response r = request("GET", "vault.enc", null, null)) {
            exists = r.code() != 404;
            if (exists) {
                check(r);
                etag = r.header("ETag");
                cloud = VaultCodec.decrypt(data(r), pass);
            } else {
                if (local.getJSONObject("baseline").length() > 0)
                    throw new IllegalStateException("云端资料库已丢失，请检查账号或恢复云端文件");
                cloud = new JSONObject().put("records", new JSONObject()).put("deleted", new JSONArray());
            }
            JSONArray changes = merge(local, cloud, new JSONObject()).getJSONArray("changes");
            phrase = pass;
            return changes;
        } catch (Exception e) {
            clear();
            throw e;
        }
    }

    synchronized void commit(JSONObject choices) throws Exception {
        if (phrase == null) throw new IllegalStateException("请重新预览");
        synchronized (vault) {
            if (!equal(local.getJSONObject("records"), vault.read().getJSONObject("records")))
                throw new IllegalStateException("本地已变更，请重新预览");
            JSONObject plan = merge(local, cloud, choices);
            JSONArray changes = plan.getJSONArray("changes");
            for (int i = 0; i < changes.length(); i++) {
                JSONObject change = changes.getJSONObject(i);
                if ("冲突".equals(change.getString("action")) &&
                        !choices.optString(change.getString("id")).matches("local|cloud"))
                    throw new IllegalArgumentException("请解决所有冲突");
            }
            JSONObject result = plan.getJSONObject("snapshot");
            VaultCodec.validate(result);
            if (!exists || !equal(result.getJSONObject("records"), cloud.getJSONObject("records"))) {
                if (exists && !validRevision(etag))
                    throw new IllegalStateException("服务器未提供可安全使用的 ETag，已停止写入");
                byte[] encrypted = VaultCodec.encrypt(result, phrase);
                if (!exists) try (Response r = request("MKCOL", "", new byte[0], null)) {
                    if (r.code() != 405) check(r);
                }
                String probe = ".conditional-" + UUID.randomUUID();
                try (Response r = request("PUT", probe, new byte[]{1}, "*")) { check(r); }
                String invalid = !exists ? "*" : etag.startsWith("\"") ? "\"invalid-revision\"" : "invalid-revision";
                try (Response r = request("PUT", probe, new byte[]{2}, invalid)) {
                    if (r.code() != 412) throw new IllegalStateException("服务器未支持安全的条件写入");
                } finally {
                    try (Response cleanup = request("DELETE", probe, null, null)) { check(cleanup); }
                }
                try (Response r = request("PUT", "vault.enc", encrypted, exists ? etag : "*")) { check(r); }
                try (Response r = request("GET", "vault.enc", null, null)) {
                    check(r);
                    if (!equal(result, VaultCodec.decrypt(data(r), phrase)))
                        throw new IllegalStateException("云端校验失败，请重新预览");
                }
            }
            JSONObject state = vault.read();
            state.put("records", result.getJSONObject("records")).put("baseline", result.getJSONObject("records"))
                    .put("account", account).put("lastSync", System.currentTimeMillis());
            vault.save(state);
            clear();
        }
    }

    synchronized void clear() {
        auth = phrase = account = etag = null;
        local = cloud = null;
    }
}
