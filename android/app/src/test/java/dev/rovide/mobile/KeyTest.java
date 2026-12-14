package dev.rovide.mobile;

import com.jcraft.jsch.JSch;
import com.jcraft.jsch.KeyPair;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class KeyTest {
    @Test public void importsPrivateKeyAndRejectsPublicFile() throws Exception {
        KeyPair pair = KeyPair.genKeyPair(new JSch(),KeyPair.RSA,2048);
        ByteArrayOutputStream file = new ByteArrayOutputStream();
        pair.writePrivateKey(file);
        JSONObject value = PrivateKeyImport.read(new ByteArrayInputStream(file.toByteArray()),()->null);
        assertEquals("ssh-rsa",value.getString("algorithm"));
        assertFalse(value.getBoolean("encrypted"));
        assertTrue(value.getString("fingerprint").startsWith("2048 SHA256:"));
        assertEquals(file.toString("UTF-8"),value.getString("privateKey"));
        assertThrows(IllegalArgumentException.class,()->PrivateKeyImport.read(
                new ByteArrayInputStream(value.getString("publicKey").getBytes(StandardCharsets.UTF_8)),()->null));
        file.reset();
        pair.writePrivateKey(file,"fixture".getBytes(StandardCharsets.UTF_8));
        assertThrows(IllegalArgumentException.class,()->PrivateKeyImport.read(
                new ByteArrayInputStream(file.toByteArray()),()->"wrong"));
        JSONObject unlocked = PrivateKeyImport.read(new ByteArrayInputStream(file.toByteArray()),()->"fixture");
        assertTrue(unlocked.getBoolean("encrypted"));
        assertEquals(value.getString("publicKey"),unlocked.getString("publicKey"));
        pair.dispose();
    }
}
