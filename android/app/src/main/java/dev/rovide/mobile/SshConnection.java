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

    private final java.util.List<Session> connections=new java.util.concurrent.CopyOnWriteArrayList<>();
    private Session login(JSONObject records, JSONObject value, Session previous) throws Exception {
            JSONObject host=value.getJSONObject("host");
            if (!host.isNull("proxy") || !host.isNull("proxyCommand") || !host.isNull("proxyJump"))
                throw new IllegalArgumentException("此主机需要外部代理，请在 Windows 端连接");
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
                if (pass == null) return null;
                jsch.addIdentity(keyId, key.getString("privateKey").getBytes(StandardCharsets.UTF_8),
                        null, pass.isEmpty() ? null : pass.getBytes(StandardCharsets.UTF_8));
            }
            String password = DeviceVault.text(value, "password");
            if (password.isEmpty() && username.equals(DeviceVault.text(identity, "username")))
                password = DeviceVault.text(identity, "password");
            if (password.isEmpty() && keyId.isEmpty()) {
                password = ui.prompt("SSH 密码", username + "@" + address, true);
                if (password == null) return null;
            }
            if (closed) return null;
            if(previous!=null){
                port=previous.setPortForwardingL("127.0.0.1",0,target,port);
                target="127.0.0.1";
            }
            Session session = jsch.getSession(username, target, port);
            connections.add(session);
            if(closed){session.disconnect();return null;}
            session.setConfig("StrictHostKeyChecking", "yes");
            session.setConfig("PreferredAuthentications", "publickey,password,keyboard-interactive");
            session.setServerAliveInterval(15000);
            session.setServerAliveCountMax(3);
            if (!password.isEmpty()) session.setPassword(password);
            session.connect(20000);
            if (closed) return null;
            return session;
    }

    private JSONObject authenticate(JSONObject records, String id, JSONObject route) throws Exception {
            JSONObject value = records.getJSONObject("host:" + id).getJSONObject("value");
            JSONObject host = value.getJSONObject("host");
            if(route!=null){
                JSONArray routes=host.optJSONObject("workspace")==null?null:host.getJSONObject("workspace").optJSONArray("routes");
                boolean found=false;
                for(int i=-1;i<(routes==null?0:routes.length());i++){
                    JSONObject candidate=i<0?host:routes.getJSONObject(i);
                    JSONArray hops=candidate.optJSONArray("jumpHosts");
                    if(candidate.getString("target").equals(route.getString("target"))&&candidate.optInt("port",22)==route.getInt("port")
                            &&(hops==null?"[]":hops.toString()).equals(route.getJSONArray("jumpHosts").toString())){
                        host.put("target",candidate.getString("target")).put("port",candidate.optInt("port",22)).put("jumpHosts",hops);
                        found=true;
                        break;
                    }
                }
                if(!found)throw new IllegalArgumentException("线路已变更，请重新连接");
            }
            JSONArray jumps = host.optJSONArray("jumpHosts");
            Session previous=null;
            java.util.Set<String> visited=new java.util.HashSet<>();
            visited.add(id);
            if(jumps!=null)for(int i=0;i<jumps.length();i++){
                String hop=jumps.getString(i);
                if(i>=8||!visited.add(hop))throw new IllegalArgumentException("跳板链无效");
                JSONObject via=records.getJSONObject("host:"+hop).getJSONObject("value");
                JSONArray nested=via.getJSONObject("host").optJSONArray("jumpHosts");
                if(nested!=null && nested.length()>0)throw new IllegalArgumentException("请按顺序列出跳板，不使用嵌套跳板");
                previous=login(records,via,previous);
                if(previous==null)throw new IllegalStateException("跳板连接已取消");
            }
            session=login(records,value,previous);
            if(session==null||closed)throw new IllegalStateException("连接已取消");
            return host;
    }

    private static String quote(String value) {
        return "'" + value.replace("'", "'\\''") + "'";
    }

    String control(JSONObject records, JSONObject args, InputStream source) throws Exception {
        String action=args.getString("action"), target=args.getString("target"), name=args.getString("name");
        if (!action.matches("list|rename|kill") || (!action.equals("list") && !target.matches("[0-9]{1,16}")) ||
                (action.equals("rename") && !name.matches("[a-zA-Z0-9_][a-zA-Z0-9_-]{0,47}"))) throw new IllegalArgumentException("会话参数无效");
        try {
            if (session==null) authenticate(records,args.getString("hostId"),args.optJSONObject("route"));
            return execute("sh -c " + quote(readBounded(source).replace("\r","")) + " rovide " + action + " " +
                    quote(target) + " " + quote(args.getString("created")) + " " + quote(name));
        } finally { if (writer==null) close(); }
    }

    void run(JSONObject records,String id,String name,String directory,String tmuxId,long created,boolean exclusive,JSONObject route) {
        try {
            JSONObject host=authenticate(records,id,route);
            JSONObject ws=host.optJSONObject("workspace");
            String dir=!tmuxId.isEmpty()?"":!name.isEmpty()||!directory.isEmpty()?directory:ws==null?"":ws.optString("directory");
            if(!dir.isEmpty() && (!dir.startsWith("/") || dir.matches("(?s).*\\p{Cntrl}.*")))throw new IllegalArgumentException("启动目录必须是绝对路径");
            String cd=dir.isEmpty()?"":"cd -- '"+dir.replace("'","'\\''")+"' || exit 72; ";
            int openingCols = cols, openingRows = rows;
            if (tmuxId.isEmpty() && name.isEmpty() && dir.isEmpty()) {
                ChannelShell shell = (ChannelShell) session.openChannel("shell");
                shell.setPtyType("xterm-256color", openingCols, openingRows, 0, 0);
                channel = shell;
            } else {
                if (!name.isEmpty() && !name.matches("[a-zA-Z0-9_][a-zA-Z0-9_-]{0,47}"))
                    throw new IllegalArgumentException("会话名无效");
                ChannelExec exec = (ChannelExec) session.openChannel("exec");
                exec.setPty(true);
                exec.setPtyType("xterm-256color", openingCols, openingRows, 0, 0);
                if(!tmuxId.isEmpty()){
                    if(!tmuxId.matches("[0-9]{1,16}"))throw new IllegalArgumentException("会话编号无效");
                    exec.setCommand("[ \"$(tmux display-message -p -t '$"+tmuxId+"' '#{session_created}')\" = '"+created+"' ] || { echo 'Rovide: tmux session expired'; exit 1; }; exec tmux attach-session " + (exclusive?"-d ":"") + "-t '$" + tmuxId + "'");
                }else exec.setCommand(cd+(name.isEmpty()?"exec \"$SHELL\" -i":"command -v tmux >/dev/null 2>&1 || { echo 'tmux not installed'; exit 127; }; exec tmux new-session -s '" + name + "'" + (dir.isEmpty()?"":" -c \"$PWD\"")));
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

    private static String readBounded(InputStream input) throws Exception {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        for (int n; (n = input.read(buf)) >= 0;) {
            if (out.size() + n > 262144) throw new IllegalStateException("监控数据过大");
            out.write(buf, 0, n);
        }
        return out.toString("UTF-8");
    }

    private String execute(String command) throws Exception {
        ChannelExec exec = (ChannelExec)session.openChannel("exec");
        java.util.Timer timer = new java.util.Timer(true);
        try {
            timer.schedule(new java.util.TimerTask() {
                public void run() { exec.disconnect(); }
            }, 16000);
            exec.setCommand(command);
            InputStream in = exec.getInputStream();
            exec.connect(6000);
            String data = readBounded(in).trim();
            if (data.isEmpty()) throw new IllegalStateException("请检查远端 Python 3 或 curl");
            return data;
        } finally {
            timer.cancel();
            exec.disconnect();
        }
    }

    JSONObject metrics(InputStream source) throws Exception {
        String code = readBounded(source);
        long start = android.os.SystemClock.elapsedRealtime();
        JSONObject data = new JSONObject(execute("python3 -c '" + code.replace("'", "'\\''") + "'"));
        return data.put("latency", Math.max(0L,android.os.SystemClock.elapsedRealtime() - start - data.optLong("collectorMs")));
    }

    JSONArray probe(int port, boolean socks) throws Exception {
        if (port < 1 || port > 65535) throw new IllegalArgumentException("端口无效");
        String result = execute("for url in https://www.google.com/generate_204 https://github.com/ https://pypi.org/; do curl -q --noproxy '' --proxy "
            + (socks ? "socks5h" : "http") + "://127.0.0.1:" + port
            + " --max-time 3 --silent --output /dev/null --write-out '%{http_code} %{time_total}\\n' \"$url\"; done");
        return new JSONArray(java.util.Arrays.asList(result.split("\\n")));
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
        for(int i=connections.size()-1;i>=0;i--)connections.get(i).disconnect();
    }
}
