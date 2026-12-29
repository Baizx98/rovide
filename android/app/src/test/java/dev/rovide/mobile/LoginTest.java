package dev.rovide.mobile;

import com.jcraft.jsch.JSch;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.charset.StandardCharsets;
import org.junit.Test;
import org.junit.Assume;
import static org.junit.Assert.*;

public class LoginTest {
    @Test public void pairLoopback() throws Exception {
        Assume.assumeNotNull(System.getenv("ROVIDE_LOOP"));
        Path root = Path.of(System.getenv("ROVIDE_LOOP"));
        try (var input = Files.newInputStream(root.resolve("client"))) {
            var material = PrivateKeyImport.read(input, () -> null);
            assertEquals(new String(Files.readAllBytes(root.resolve("client.pub")), StandardCharsets.UTF_8).trim(),material.getString("publicKey"));
            JSch ssh = new JSch();
            ssh.setKnownHosts(root.resolve("known").toString());
            ssh.addIdentity("managed",material.getString("privateKey").getBytes(StandardCharsets.UTF_8), null, null);
            var session = ssh.getSession("dev","127.0.0.1",Integer.parseInt(System.getenv("ROVIDE_PORT")));
            session.setConfig("StrictHostKeyChecking","yes");
            session.setConfig("PreferredAuthentications","publickey");
            try {
                session.connect(12000);
                assertTrue(session.isConnected());
            } finally { session.disconnect(); }
        }
    }
}
