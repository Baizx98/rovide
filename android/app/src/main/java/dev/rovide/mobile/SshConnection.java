package dev.rovide.mobile;

import com.jcraft.jsch.Channel;
import com.jcraft.jsch.ChannelExec;
import com.jcraft.jsch.ChannelSftp;
import com.jcraft.jsch.ChannelShell;
import com.jcraft.jsch.HostKey;
import com.jcraft.jsch.HostKeyRepository;
import com.jcraft.jsch.JSch;
import com.jcraft.jsch.Session;
import com.jcraft.jsch.UserInfo;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.Vector;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import org.json.JSONArray;
import org.json.JSONObject;

final class SshConnection {
    interface Frontend {
        void event(String type, String data);
        String prompt(String title, String message, boolean secret) throws Exception;
        String pinnedKey(String address);
        void pin(String address, String fingerprint);
    }
    private final Frontend ui;
    private final ExecutorService send = Executors.newSingleThreadExecutor();
    private final Semaphore capacity = new Semaphore(32);
    private volatile boolean closed;
    private volatile Session session;
    private volatile Channel channel;
    private volatile OutputStream writer;
    private volatile int cols, rows;
    private String verificationError;

    SshConnection(Frontend frontend, int cols, int rows) {
        ui = frontend;
        this.cols = cols;
        this.rows = rows;
    }

    private HostKeyRepository verifier(String address) {
        return new HostKeyRepository() {
            public int check(String host, byte[] key) {
                try {
                    String digest = "SHA256:" + Base64.getEncoder().withoutPadding()
                            .encodeToString(MessageDigest.getInstance("SHA-256").digest(key));
                    String pin = ui.pinnedKey(address);
                    if (digest.equals(pin)) return OK;
                    if (pin != null) {
                        verificationError = "主机指纹已改变，已拒绝连接。请向管理员核实 " + address;
                        return CHANGED;
                    }
                    if (!closed && ui.prompt("确认服务器指纹", address + "\n\n" + digest +
                            "\n\n请通过可信渠道核实后再信任。", false) != null && !closed) {
                        ui.pin(address, digest);
                        return OK;
                    }
                } catch (Exception e) {
                    verificationError = "无法保存主机指纹";
                }
                return NOT_INCLUDED;
            }
            public void add(HostKey key, UserInfo info) {}
            public void remove(String host, String type) {}
            public void remove(String host, String type, byte[] key) {}
            public String getKnownHostsRepositoryID() { return "Rovide"; }
            public HostKey[] getHostKey() { return new HostKey[0]; }
            public HostKey[] getHostKey(String host, String type) { return new HostKey[0]; }
        };
    }

    void run(JSONObject records, String id, String name) {
        try {
            JSONObject value = records.getJSONObject("host:" + id).getJSONObject("value");
            JSONObject host = value.getJSONObject("host");
            if (!host.isNull("proxy") || !host.isNull("proxyCommand") || !host.isNull("proxyJump") ||
                    (host.optJSONArray("jumpHosts") != null && host.getJSONArray("jumpHosts").length() > 0))
                throw new IllegalArgumentException("此主机需要代理或跳板，请在 Windows 端连接");
            String target = host.getString("target");
            int port = host.optInt("port", 22);
            String address = "[" + target + "]:" + port;
            JSONObject identity = host.isNull("identityId") ? new JSONObject() :
                    records.getJSONObject("identity:" + host.getString("identityId")).getJSONObject("value");
            String username = DeviceVault.text(host, "username");
            if (username.isEmpty()) username = DeviceVault.text(identity, "username");
            if (username.isEmpty()) throw new IllegalArgumentException("请先编辑主机，填写用户名");
            JSch jsch = new JSch();
            jsch.setHostKeyRepository(verifier(address));
            String keyId = DeviceVault.text(value, "keyRef");
            if (keyId.isEmpty()) keyId = DeviceVault.text(identity, "keyRef");
            if (!keyId.isEmpty()) {
                JSONObject key = records.getJSONObject(keyId).getJSONObject("value");
                String pass = key.optBoolean("encrypted") ? ui.prompt("SSH 私钥口令", address, true) : "";
                if (pass == null) return;
                jsch.addIdentity(keyId, key.getString("privateKey").getBytes(StandardCharsets.UTF_8),
                        null, pass.isEmpty() ? null : pass.getBytes(StandardCharsets.UTF_8));
            }
            String password = DeviceVault.text(value, "password");
            if (password.isEmpty() && username.equals(DeviceVault.text(identity, "username")))
                password = DeviceVault.text(identity, "password");
            if (password.isEmpty() && keyId.isEmpty()) {
                password = ui.prompt("SSH 密码", username + "@" + address, true);
                if (password == null) return;
            }
            if (closed) return;
            session = jsch.getSession(username, target, port);
            session.setConfig("StrictHostKeyChecking", "yes");
            session.setConfig("PreferredAuthentications", "publickey,password,keyboard-interactive");
            session.setServerAliveInterval(15000);
            session.setServerAliveCountMax(3);
            if (!password.isEmpty()) session.setPassword(password);
            session.connect(20000);
            if (closed) return;
            int openingCols = cols, openingRows = rows;
            if (name.isEmpty()) {
                ChannelShell shell = (ChannelShell) session.openChannel("shell");
                shell.setPtyType("xterm-256color", openingCols, openingRows, 0, 0);
                channel = shell;
            } else {
                if (!name.matches("[a-zA-Z0-9_][a-zA-Z0-9_-]{0,47}"))
                    throw new IllegalArgumentException("会话名无效");
                ChannelExec exec = (ChannelExec) session.openChannel("exec");
                exec.setPty(true);
                exec.setPtyType("xterm-256color", openingCols, openingRows, 0, 0);
                exec.setCommand("command -v tmux >/dev/null 2>&1 || { echo 'tmux not installed'; exit 127; }; exec tmux new-session -A -s '" + name + "'");
                channel = exec;
            }
            InputStream input = channel.getInputStream();
            writer = channel.getOutputStream();
            channel.connect(15000);
            if (closed) return;
            // Only replay a size change if it arrived while opening the channel.
            if (cols != openingCols || rows != openingRows) resize(cols, rows);
            ui.event("connected", "");
            byte[] buffer = new byte[8192];
            int count;
            while (!closed && (count = input.read(buffer)) >= 0) {
                capacity.acquire();
                if (closed) break;
                ui.event("data", Base64.getEncoder().encodeToString(java.util.Arrays.copyOf(buffer, count)));
            }
        } catch (Exception e) {
            if (!closed) ui.event("error", verificationError != null ? verificationError :
                    (e.getMessage() == null ? "SSH 连接失败" : e.getMessage()));
        } finally {
            close();
            ui.event("exit", "");
        }
    }

    void ack() { capacity.release(); }

    void write(String text) {
        if (closed || writer == null) return;
        send.execute(() -> {
            try {
                writer.write(text.getBytes(StandardCharsets.UTF_8));
                writer.flush();
            } catch (Exception e) {
                if (!closed) ui.event("error", "终端写入失败");
                close();
            }
        });
    }

    void resize(int width, int height) {
        cols = Math.max(2, Math.min(1000, width));
        rows = Math.max(1, Math.min(500, height));
        if (channel instanceof ChannelShell) ((ChannelShell) channel).setPtySize(cols, rows, 0, 0);
        if (channel instanceof ChannelExec) ((ChannelExec) channel).setPtySize(cols, rows, 0, 0);
    }

    interface FileAction { Object apply(ChannelSftp sftp) throws Exception; }
    Object files(FileAction action) throws Exception {
        if (closed || session == null || !session.isConnected()) throw new IllegalStateException("SSH 已断开");
        ChannelSftp sftp = (ChannelSftp)session.openChannel("sftp");
        try {
            sftp.connect(15000);
            return action.apply(sftp);
        } finally {
            sftp.disconnect();
        }
    }

    JSONObject list(String directory) throws Exception {
        return (JSONObject) files(sftp -> {
            if (!directory.isEmpty()) sftp.cd(directory);
            JSONArray entries = new JSONArray();
            Vector<ChannelSftp.LsEntry> items = sftp.ls(".");
            for (ChannelSftp.LsEntry item : items) {
                String filename = item.getFilename();
                if (filename.equals(".") || filename.equals("..")) continue;
                entries.put(new JSONObject().put("name", filename).put("directory", item.getAttrs().isDir())
                        .put("size", item.getAttrs().getSize()));
            }
            return new JSONObject().put("path", sftp.pwd()).put("entries", entries);
        });
    }

    void close() {
        closed = true;
        capacity.release();
        send.shutdownNow();
        if (channel != null) channel.disconnect();
        if (session != null) session.disconnect();
    }
}
