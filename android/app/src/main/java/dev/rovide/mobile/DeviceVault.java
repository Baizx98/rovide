package dev.rovide.mobile;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONObject;

final class DeviceVault implements Nutstore.Store {
    private static final String ALIAS = "rovide.mobile.v1";
    private final AtomicFile file;

    DeviceVault(Context context) {
        file = new AtomicFile(new File(context.getNoBackupFilesDir(), "vault.bin"));
    }

    private SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        KeyGenerator generator = KeyGenerator.getInstance("AES", "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }

    public synchronized JSONObject read() throws Exception {
        if (!file.getBaseFile().exists()) return new JSONObject()
                .put("records", new JSONObject()).put("baseline", new JSONObject());
        byte[] bytes = file.readFully();
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, bytes, 0, 12));
        return new JSONObject(new String(c.doFinal(bytes, 12, bytes.length - 12), StandardCharsets.UTF_8));
    }

    public synchronized void save(JSONObject state) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, key());
        byte[] plain = state.toString().getBytes(StandardCharsets.UTF_8);
        byte[] encrypted;
        try {
            encrypted = c.doFinal(plain);
        } finally {
            Arrays.fill(plain, (byte) 0);
        }
        FileOutputStream output = file.startWrite();
        try {
            output.write(c.getIV());
            output.write(encrypted);
            file.finishWrite(output);
        } catch (Exception e) {
            file.failWrite(output);
            throw e;
        }
    }

    synchronized JSONObject overview() throws Exception {
        JSONObject state = read(), records = state.getJSONObject("records");
        JSONArray hosts = new JSONArray(), keys = new JSONArray();
        for (java.util.Iterator<String> it = records.keys(); it.hasNext();) {
            String id = it.next();
            JSONObject record = records.getJSONObject(id), value = record.getJSONObject("value");
            if (id.startsWith("host:")) {
                JSONObject host = value.getJSONObject("host");
                hosts.put(new JSONObject().put("id", host.getString("id")).put("name", record.getString("name"))
                        .put("target", host.getString("target")).put("port", host.optInt("port", 22))
                        .put("username", text(host, "username")).put("group", host.optString("group"))
                        .put("keyRef", text(value, "keyRef")).put("hasPassword", !value.isNull("password"))
                        .put("tags", host.optJSONArray("tags")).put("workspace",host.optJSONObject("workspace")).put("jumpHosts",host.optJSONArray("jumpHosts")));
            } else if (id.startsWith("key:")) {
                keys.put(new JSONObject().put("id", id).put("name", record.getString("name"))
                        .put("publicKey",value.optString("publicKey")).put("fingerprint", value.optString("fingerprint")));
            }
        }
        return new JSONObject().put("hosts", hosts).put("keys", keys)
                .put("account", state.optString("account")).put("lastSync", state.optLong("lastSync"))
                .put("snippets", state.optJSONArray("snippets"));
    }

    static String text(JSONObject object, String key) {
        return object.isNull(key) ? "" : object.optString(key);
    }

    synchronized void importKey(String name, JSONObject material) throws Exception {
        name = name.trim();
        if (name.isEmpty() || name.getBytes(StandardCharsets.UTF_8).length > 120)
            throw new IllegalArgumentException("密钥名称无效");
        JSONObject state = read(), records = state.getJSONObject("records");
        for (java.util.Iterator<String> it = records.keys(); it.hasNext();) {
            String id = it.next();
            if (id.startsWith("key:") && records.getJSONObject(id).getJSONObject("value")
                    .getString("publicKey").startsWith(material.getString("publicKey")))
                throw new IllegalArgumentException("该密钥已经存在");
        }
        records.put("key:" + UUID.randomUUID(), new JSONObject()
                .put("kind","key").put("name",name).put("value",material));
        save(state);
    }

    synchronized void edit(String action, JSONObject args) throws Exception {
        JSONObject state = read(), records = state.getJSONObject("records");
        String id = args.optString("id");
        if (action.equals("removeKey")) {
            if (!id.startsWith("key:") || !records.has(id)) throw new IllegalArgumentException("密钥不存在");
            records.remove(id);
            VaultCodec.validate(new JSONObject().put("version", 1).put("revision", UUID.randomUUID().toString())
                    .put("records", records).put("deleted", new JSONArray()));
            save(state);
            return;
        }
        if (action.equals("snippets")) {
            state.put("snippets", args.getJSONArray("snippets"));
            save(state);
            return;
        }
        if (!id.isEmpty() && !records.has("host:" + id)) throw new IllegalArgumentException("主机已被移除");
        if (action.equals("remove")) records.remove("host:" + id);
        else {
            if (id.isEmpty()) id = UUID.randomUUID().toString();
            String name = args.getString("name").trim(), target = args.getString("target").trim();
            String user = args.getString("username").trim();
            if (name.isEmpty() || name.getBytes(StandardCharsets.UTF_8).length > 120 ||
                    target.isEmpty() || target.matches(".*[\\s/@\\\\].*") || target.startsWith("-")
                    || user.isEmpty() || user.matches(".*[\\s/@\\\\].*") || user.startsWith("-"))
                throw new IllegalArgumentException("请检查名称、地址与用户名");
            JSONObject old = records.optJSONObject("host:" + id);
            JSONObject value = old == null ? new JSONObject() : old.getJSONObject("value");
            JSONObject host = old == null ? new JSONObject() : value.getJSONObject("host");
            if (old == null) {
                host.put("tags", new JSONArray()).put("jumpHosts", new JSONArray()).put("environment", "");
                for (String field : new String[]{"identityFile","identityId","proxyJump","proxyCommand","proxy"})
                    host.put(field, JSONObject.NULL);
                for (String field : new String[]{"password","proxyPassword","keyHint","systemAlias"})
                    value.put(field, JSONObject.NULL);
            }
            if (args.optJSONObject("workspace")!=null) host.put("workspace",args.getJSONObject("workspace"));
            if (args.has("jumpHosts")) host.put("jumpHosts",args.getJSONArray("jumpHosts"));
            host.put("id", id).put("name", name).put("target", target).put("username", user)
                    .put("port", args.getInt("port")).put("group", args.optString("group")).put("source", "app");
            String key = args.optString("keyRef");
            if (!key.isEmpty() && !key.startsWith("key:")) throw new IllegalArgumentException("密钥无效");
            value.put("host", host).put("keyRef", key.isEmpty() ? JSONObject.NULL : key);
            if (args.optBoolean("clearPassword")) value.put("password", JSONObject.NULL);
            if (!args.optString("password").isEmpty()) value.put("password", args.getString("password"));
            args.put("id",id);
            records.put("host:" + id, new JSONObject().put("kind", "host").put("name", name).put("value", value));
        }
        VaultCodec.validate(new JSONObject().put("version", 1).put("revision", UUID.randomUUID().toString())
                .put("records", records).put("deleted", new JSONArray()));
        save(state);
    }
}
