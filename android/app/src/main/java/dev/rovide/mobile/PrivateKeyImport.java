package dev.rovide.mobile;

import com.jcraft.jsch.JSch;
import com.jcraft.jsch.KeyPair;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Base64;
import org.json.JSONObject;

final class PrivateKeyImport {
    interface Unlock { String ask() throws Exception; }

    static JSONObject read(InputStream input, Unlock unlock) throws Exception {
        ByteArrayOutputStream data = new ByteArrayOutputStream();
        byte[] block = new byte[4096];
        for (int n; (n = input.read(block)) >= 0;) {
            if (data.size() + n > 1024 * 1024) throw new IllegalArgumentException("私钥文件超过 1 MiB");
            data.write(block, 0, n);
        }
        Arrays.fill(block, (byte)0);
        byte[] bytes = data.toByteArray();
        KeyPair pair = null;
        try {
            String pem = new String(bytes,StandardCharsets.UTF_8);
            if (!pem.startsWith("-----BEGIN ") || !pem.contains("PRIVATE KEY-----"))
                throw new IllegalArgumentException("请使用 OpenSSH 或 PEM 格式的私钥文件");
            try {
                pair = KeyPair.load(new JSch(),bytes,null);
            } catch (Exception e) {
                throw new IllegalArgumentException("无法读取此格式的 SSH 私钥");
            }
            boolean encrypted = pair.isEncrypted();
            if (encrypted) {
                String phrase = unlock.ask();
                if (phrase == null || !pair.decrypt(phrase))
                    throw new IllegalArgumentException("私钥未解锁");
            }
            byte[] blob = pair.getPublicKeyBlob();
            int length = ByteBuffer.wrap(blob).getInt();
            if (length < 1 || length > blob.length - 4) throw new IllegalArgumentException("公钥格式无效");
            String algorithm = new String(blob,4,length,StandardCharsets.US_ASCII);
            String pub = algorithm + " " + Base64.getEncoder().encodeToString(blob);
            String digest = Base64.getEncoder().withoutPadding().encodeToString(
                    MessageDigest.getInstance("SHA-256").digest(blob));
            int bits = algorithm.equals("ssh-ed25519") ? 256 : pair.getKeySize();
            return new JSONObject().put("privateKey",pem).put("publicKey",pub)
                    .put("algorithm",algorithm).put("encrypted",encrypted)
                    .put("fingerprint",bits+" SHA256:"+digest);
        } finally {
            Arrays.fill(bytes,(byte)0);
            if (pair != null) pair.dispose();
        }
    }
}
