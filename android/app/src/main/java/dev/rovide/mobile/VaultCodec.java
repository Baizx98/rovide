package dev.rovide.mobile;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Arrays;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;

final class VaultCodec {
    private static final int ITERATIONS = 600_000;
    private static final int LIMIT = 16 * 1024 * 1024;
    private static final SecureRandom RNG = new SecureRandom();

    private static Cipher cipher(int mode, String phrase, byte[] salt, byte[] nonce) throws Exception {
        if (phrase.codePointCount(0, phrase.length()) < 12 ||
                phrase.getBytes(StandardCharsets.UTF_8).length > 1024)
            throw new IllegalArgumentException("加密口令至少 12 个字符，最多 1024 字节");
        PBEKeySpec spec = new PBEKeySpec(phrase.toCharArray(), salt, ITERATIONS, 256);
        byte[] key = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(mode, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, nonce));
            cipher.updateAAD("rovide:webdav:vault:v1".getBytes(StandardCharsets.UTF_8));
            return cipher;
        } finally {
            spec.clearPassword();
            Arrays.fill(key, (byte) 0);
        }
    }

    private static JSONArray array(byte[] bytes) {
        JSONArray result = new JSONArray();
        for (byte b : bytes) result.put(b & 255);
        return result;
    }

    private static byte[] bytes(JSONArray array, int length) throws Exception {
        if (array.length() != length) throw new IllegalArgumentException("加密快照长度无效");
        byte[] result = new byte[length];
        for (int i = 0; i < result.length; i++) {
            int b = array.getInt(i);
            if (b < 0 || b > 255) throw new IllegalArgumentException("快照字节无效");
            result[i] = (byte) b;
        }
        return result;
    }

    static byte[] encrypt(JSONObject snapshot, String phrase) throws Exception {
        byte[] salt = new byte[16], nonce = new byte[12];
        RNG.nextBytes(salt);
        RNG.nextBytes(nonce);
        byte[] plain = snapshot.toString().getBytes(StandardCharsets.UTF_8);
        if (plain.length > LIMIT) throw new IllegalArgumentException("同步数据超过 16 MiB");
        byte[] sealed = cipher(Cipher.ENCRYPT_MODE, phrase, salt, nonce).doFinal(plain);
        return new JSONObject().put("format", "rovide-vault").put("version", 1)
                .put("iterations", ITERATIONS).put("salt", array(salt)).put("nonce", array(nonce))
                .put("ciphertext", array(sealed)).toString().getBytes(StandardCharsets.UTF_8);
    }

    static JSONObject decrypt(byte[] data, String phrase) throws Exception {
        JSONObject envelope = new JSONObject(new String(data, StandardCharsets.UTF_8));
        if (!"rovide-vault".equals(envelope.getString("format")) || envelope.getInt("version") != 1
                || envelope.getInt("iterations") != ITERATIONS)
            throw new IllegalArgumentException("不支持的快照格式");
        JSONArray encrypted = envelope.getJSONArray("ciphertext");
        if (encrypted.length() > LIMIT + 16) throw new IllegalArgumentException("快照过大");
        Cipher cipher = cipher(Cipher.DECRYPT_MODE, phrase, bytes(envelope.getJSONArray("salt"), 16),
                bytes(envelope.getJSONArray("nonce"), 12));
        byte[] plain = cipher.doFinal(bytes(encrypted, encrypted.length()));
        JSONObject snapshot = new JSONObject(new String(plain, StandardCharsets.UTF_8));
        validate(snapshot);
        return snapshot;
    }

    static void validate(JSONObject snapshot) throws Exception {
        UUID.fromString(snapshot.getString("revision"));
        JSONObject records = snapshot.getJSONObject("records");
        JSONArray deleted = snapshot.getJSONArray("deleted");
        if (snapshot.getInt("version") != 1 || records.length() > 2048 || deleted.length() > 10000)
            throw new IllegalArgumentException("资料库版本或记录数无效");
        for (int i = 0; i < deleted.length(); i++) {
            String id = deleted.getString(i);
            if (records.has(id) || !id.matches("(host|key|identity):[0-9a-fA-F-]{36}"))
                throw new IllegalArgumentException("删除记录冲突");
        }
        for (java.util.Iterator<String> it = records.keys(); it.hasNext();) {
            String id = it.next();
            JSONObject record = records.getJSONObject(id);
            String kind = record.getString("kind");
            String uuid = id.substring(id.indexOf(':') + 1);
            UUID.fromString(uuid);
            if (!id.equals(kind + ":" + uuid) || !kind.matches("host|identity|key") ||
                    record.getString("name").trim().isEmpty()) throw new IllegalArgumentException("记录无效");
            JSONObject value = record.getJSONObject("value");
            if (!value.isNull("keyRef") && (!value.getString("keyRef").startsWith("key:")
                    || !records.has(value.getString("keyRef"))))
                throw new IllegalArgumentException("请先解除主机或身份对密钥的引用");
            for (String field : new String[]{"password","proxyPassword"}) {
                if (value.isNull(field)) continue;
                String password = value.getString(field);
                if (password.getBytes(StandardCharsets.UTF_8).length > 4096 ||
                        password.indexOf('\n') >= 0 || password.indexOf('\r') >= 0 || password.indexOf(0) >= 0)
                    throw new IllegalArgumentException("同步密码格式无效");
            }
            if (kind.equals("key") && (!value.getString("privateKey").startsWith("-----BEGIN ") ||
                    value.getString("privateKey").length() > 1024 * 1024 ||
                    value.getString("publicKey").isEmpty()))
                throw new IllegalArgumentException("密钥格式无效");
            if (kind.equals("identity") && !uuid.equals(value.getString("id")))
                throw new IllegalArgumentException("身份标识无效");
            if (!kind.equals("host")) continue;
            JSONObject host = value.getJSONObject("host");
            if (!uuid.equals(host.getString("id")) || !record.getString("name").equals(host.getString("name"))
                    || !"app".equals(host.getString("source")) || !host.isNull("identityFile")
                    || host.getString("target").isEmpty() || host.optInt("port", 22) < 1
                    || host.optInt("port", 22) > 65535) throw new IllegalArgumentException("主机记录无效");
            if (!host.isNull("identityId") && !records.has("identity:" + host.getString("identityId")))
                throw new IllegalArgumentException("关联的身份不存在");
            JSONObject ws = host.optJSONObject("workspace");
            if (ws != null) {
                String dir = ws.optString("directory");
                if (!dir.isEmpty() && (!dir.startsWith("/") || dir.matches("(?s).*\\p{Cntrl}.*") || dir.getBytes(StandardCharsets.UTF_8).length>2048))
                    throw new IllegalArgumentException("请输入绝对路径");
                JSONArray routes = ws.getJSONArray("routes");
                if (routes.length()>16) throw new IllegalArgumentException("最多 16 条备用线路");
                for(int j=0;j<routes.length();j++){
                    JSONObject r=routes.getJSONObject(j);
                    JSONArray refs=r.getJSONArray("jumpHosts");
                    for(int n=0;n<refs.length();n++)if(uuid.equals(refs.getString(n))||!records.has("host:"+refs.getString(n)))
                        throw new IllegalArgumentException("请检查备用线路的跳板主机");
                    String addr=r.getString("target");
                    if(r.getString("name").trim().isEmpty() || addr.isEmpty() || addr.startsWith("-") ||
                       addr.matches("(?s).*[\\s/@\\\\\\p{Cntrl}].*") || r.getInt("port")<1 || r.getInt("port")>65535)
                        throw new IllegalArgumentException("请检查线路名称、地址和端口");
                }
            }
            JSONArray jumps = host.optJSONArray("jumpHosts");
            if(jumps!=null && (jumps.length()>8 || jumps.toString().contains("\""+uuid+"\"")))
                throw new IllegalArgumentException("不能将自身设为跳板");
            if (jumps != null) for (int i = 0; i < jumps.length(); i++)
                if (!records.has("host:" + jumps.getString(i)))
                    throw new IllegalArgumentException("请先解除跳板主机引用");
        }
    }
}
