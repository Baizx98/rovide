package dev.rovide.mobile;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net/";
    private static final int DOWNLOAD = 10, UPLOAD = 11, IMPORT_KEY = 12;
    private final ExecutorService tasks = Executors.newCachedThreadPool();
    private final Map<String, SshConnection> sessions = new ConcurrentHashMap<>();
    private SharedPreferences pins;
    private DeviceVault vault;
    private Nutstore sync;
    private WebView view;
    private JSONObject transfer;
    private volatile boolean destroyed;
    private boolean serviceRunning;

    private void refreshSessionService() {
        if (destroyed) return;
        Intent intent = new Intent(this, SessionService.class);
        if (sessions.isEmpty()) {
            if (serviceRunning) stopService(intent);
            serviceRunning = false;
        } else if (!serviceRunning) {
            // Invoked while the activity is visible. Android can reject starts during a transition.
            try {
                startForegroundService(intent);
                serviceRunning = true;
            } catch (IllegalStateException ignored) {
                // onResume retries while any sessions remain open.
            }
        }
    }

    @Override protected void onResume() {
        super.onResume();
        refreshSessionService();
    }

    private void offerNotification() {
        if (destroyed || !hasWindowFocus() || android.os.Build.VERSION.SDK_INT < 33) return;
        String permission = android.Manifest.permission.POST_NOTIFICATIONS;
        SharedPreferences prefs = getSharedPreferences("notification", MODE_PRIVATE);
        if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED && !prefs.getBoolean("asked",false)) {
            prefs.edit().putBoolean("asked",true).apply();
            requestPermissions(new String[]{permission}, 23);
        }
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(16, 17, 19));
        getWindow().setNavigationBarColor(Color.rgb(16, 17, 19));
        vault = new DeviceVault(this);
        sync = new Nutstore(vault);
        pins = getSharedPreferences("host-keys", MODE_PRIVATE);
        view = new WebView(this);
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(Color.rgb(16, 17, 19));
        frame.addView(view);
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets margins = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(margins.left, margins.top, margins.right, margins.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(frame);
        // xterm.js runs only in the packaged UI. Deny all non-asset requests and navigations below.
        view.getSettings().setJavaScriptEnabled(true);
        view.getSettings().setAllowFileAccess(false);
        view.getSettings().setAllowContentAccess(false);
        view.getSettings().setDomStorageEnabled(true);
        view.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView web, WebResourceRequest request) { return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView web, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String path = uri.getPath();
                if (uri.toString().startsWith(ORIGIN) && path != null && path.matches("/[a-zA-Z0-9_./-]+")
                        && !path.contains("..")) {
                    try {
                        String mime = path.endsWith(".js") ? "application/javascript" :
                                path.endsWith(".css") ? "text/css" : "text/html";
                        return new WebResourceResponse(mime, "UTF-8", getAssets().open(path.substring(1)));
                    } catch (Exception ignored) {}
                }
                return new WebResourceResponse("text/plain", "UTF-8", null);
            }
        });
        view.addJavascriptInterface(new Bridge(), "RovideNative");
        view.loadUrl(ORIGIN + "index.html");
    }

    private void emit(String id, String type, Object result) {
        if (destroyed) return;
        try {
            JSONObject event = new JSONObject().put("id",id).put("type",type).put("data",result);
            String script = "window.rovideEvent(" + event + ")";
            runOnUiThread(() -> { if (!destroyed) view.evaluateJavascript(script, null); });
        } catch (Exception ignored) {}
    }

    private String promptUser(String title, String message, boolean secret) throws Exception {
        CountDownLatch latch = new CountDownLatch(1);
        String[] answer = {null};
        AlertDialog[] window = new AlertDialog[1];
        runOnUiThread(() -> {
            if (destroyed || isFinishing()) { latch.countDown(); return; }
            EditText input = new EditText(this);
            input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
            AlertDialog.Builder builder = new AlertDialog.Builder(this).setTitle(title).setMessage(message)
                    .setNegativeButton("取消", null).setPositiveButton(secret ? "连接" : "信任并连接",
                            (d, i) -> answer[0] = input.getText().toString());
            if (secret) builder.setView(input);
            window[0] = builder.create();
            window[0].setOnDismissListener(d -> latch.countDown());
            window[0].getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            window[0].show();
        });
        if (!latch.await(120, TimeUnit.SECONDS)) {
            runOnUiThread(() -> { if (window[0] != null) window[0].dismiss(); });
            return null;
        }
        return answer[0];
    }

    private SshConnection.Frontend frontend(String id) {
        return new SshConnection.Frontend() {
            public void event(String type, String data) {
                emit(id, type, data);
                if ("connected".equals(type)) runOnUiThread(MainActivity.this::offerNotification);
            }
            public String prompt(String title, String message, boolean secret) throws Exception {
                return promptUser(title, message, secret);
            }
            public String pinnedKey(String address) { return pins.getString(address, null); }
            public void pin(String address, String digest) {
                synchronized (pins) {
                    String previous = pins.getString(address, null);
                    if (previous != null && !previous.equals(digest)) throw new IllegalStateException();
                    if (!pins.edit().putString(address, digest).commit()) throw new IllegalStateException();
                }
            }
        };
    }

    private final class Bridge {
        @JavascriptInterface public void send(String raw) {
            if (destroyed) return;
            try {
                JSONObject args = new JSONObject(raw);
                String id = args.getString("id"), op = args.getString("op");
                String sessionId = args.optString("session");
                SshConnection connection = sessions.get(sessionId);
                switch (op) {
                    case "copy": case "paste":
                        runOnUiThread(() -> {
                            try {
                                if (connection == null || sessions.get(sessionId) != connection || !hasWindowFocus())
                                    throw new IllegalStateException();
                                android.content.ClipboardManager cb = getSystemService(android.content.ClipboardManager.class);
                                if ("copy".equals(op)) {
                                    cb.setPrimaryClip(android.content.ClipData.newPlainText("Rovide",args.optString("text")));
                                    emit(id, "result", true);
                                    return;
                                }
                                android.content.ClipData clip = cb.getPrimaryClip();
                                CharSequence data = clip == null || clip.getItemCount()==0 ? null : clip.getItemAt(0).getText();
                                if (data == null || data.length()==0 || data.length()>65536)
                                    throw new IllegalStateException();
                                String text = data.toString();
                                if (text.matches("(?s).*\\p{Cntrl}.*")) {
                                    new AlertDialog.Builder(MainActivity.this).setTitle("粘贴包含换行或控制字符")
                                        .setMessage("可能立即执行命令。仅粘贴可信文本。")
                                        .setPositiveButton("粘贴",(dialog,which)->emit(id,"result",text))
                                        .setNegativeButton("取消",(dialog,which)->emit(id,"result",""))
                                        .setOnCancelListener(dialog->emit(id,"result","")).show();
                                } else emit(id,"result",text);
                            } catch(Exception ex) { emit(id,"failure","请在前台复制或粘贴不超过 64K 的文本"); }
                        });
                        return;
                    case "ack": if (connection != null) connection.ack(); return;
                    case "write": if (connection != null) connection.write(args.getString("text")); return;
                    case "resize": if (connection != null) connection.resize(args.getInt("cols"), args.getInt("rows")); return;
                    case "close": if (connection != null) tasks.execute(connection::close); return;
                    case "connect":
                        SshConnection ssh = new SshConnection(frontend(sessionId), args.getInt("cols"), args.getInt("rows"));
                        if (sessions.putIfAbsent(sessionId, ssh) != null) return;
                        runOnUiThread(MainActivity.this::refreshSessionService);
                        tasks.execute(() -> {
                            try {
                                ssh.run(vault.read().getJSONObject("records"), args.getString("hostId"), args.optString("name"),args.optString("directory"),args.optString("tmuxId"),args.optLong("tmuxCreated"),args.optBoolean("exclusive"),args.optJSONObject("route"));
                            } catch (Exception e) {
                                emit(sessionId, "error", "无法读取本地资料库");
                                ssh.close();
                                emit(sessionId, "exit", "");
                            } finally {
                                sessions.remove(sessionId, ssh);
                                runOnUiThread(MainActivity.this::refreshSessionService);
                            }
                        });
                        return;
                    case "importKey": case "upload": case "download":
                        runOnUiThread(() -> chooseFile(args, op.equals("importKey") ? IMPORT_KEY :
                                op.equals("upload") ? UPLOAD : DOWNLOAD));
                        return;
                    default:
                        tasks.execute(() -> {
                            try {
                                Object result;
                                switch (op) {
                                    case "importText":
                                        try(InputStream in=new java.io.ByteArrayInputStream(args.getString("text").getBytes(java.nio.charset.StandardCharsets.UTF_8))){
                                            vault.importKey(args.getString("name"),PrivateKeyImport.read(in,()->promptUser("SSH 私钥口令","用于验证密钥，不会保存。",true)));
                                        }
                                        result=vault.overview();break;
                                    case "overview": result = vault.overview(); break;
                                    case "save": case "remove": case "snippets": case "removeKey":
                                        vault.edit(op, args.getJSONObject("value")); result = vault.overview(); break;
                                    case "preview": result = sync.preview(args); break;
                                    case "commit": sync.commit(args.getJSONObject("choices")); result = vault.overview(); break;
                                    case "cancel": sync.clear(); result = true; break;
                                    case "historyBlob": result=new Nutstore(vault).historyBlob(args); break;
                                    case "tmux":
                                        try (java.io.InputStream script = getAssets().open("tmux.sh")) {
                                            SshConnection control = connection==null ? new SshConnection(frontend(id),80,24) : connection;
                                            result=control.control(vault.read().getJSONObject("records"),args,script);
                                        }
                                        break;
                                    case "metrics": case "probe":
                                        if (connection == null) throw new IllegalStateException("SSH 已断开");
                                        if ("metrics".equals(op)) {
                                            try (java.io.InputStream source = getAssets().open("host_metrics.py")) {
                                                result = connection.metrics(source);
                                            }
                                        } else result = connection.probe(args.getInt("port"), args.optBoolean("socks"));
                                        break;
                                    case "files":
                                        if (connection == null) throw new IllegalStateException("会话已结束");
                                        result = connection.list(args.optString("path")); break;
                                    default: throw new IllegalArgumentException("未知操作");
                                }
                                emit(id, "result", result);
                            } catch (Exception e) {
                                String error = e instanceof javax.crypto.AEADBadTagException ? "加密口令不正确或快照损坏" : e.getMessage();
                                emit(id, "failure", error == null ? "操作失败，请检查连接或资料库" : error);
                            }
                        });
                }
            } catch (Exception ignored) { /* Invalid or stale messages have no authority. */ }
        }
    }

    private void chooseFile(JSONObject args, int request) {
        if (transfer != null) { emit(args.optString("id"), "failure", "文件选择器正在使用"); return; }
        transfer = args;
        Intent intent = new Intent(request == DOWNLOAD ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
        if (request == DOWNLOAD) intent.putExtra(Intent.EXTRA_TITLE, args.optString("name"));
        try { startActivityForResult(intent, request); }
        catch (Exception e) { transfer = null; emit(args.optString("id"), "failure", "无法打开文件选择器"); }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        JSONObject args = transfer;
        transfer = null;
        if (args == null) return;
        String id = args.optString("id");
        if (result != RESULT_OK || data == null || data.getData() == null) { emit(id, "result", false); return; }
        Uri uri = data.getData();
        tasks.execute(() -> {
            try {
                if (request == IMPORT_KEY) {
                    try (InputStream in = getContentResolver().openInputStream(uri)) {
                        JSONObject material = PrivateKeyImport.read(in,
                                () -> promptUser("SSH 私钥口令", "验证私钥时使用，不会保存此口令。", true));
                        vault.importKey(args.getString("name"), material);
                        emit(id,"result",vault.overview());
                    }
                    return;
                }
                SshConnection connection = sessions.get(args.getString("session"));
                if (connection == null) throw new IllegalStateException("会话已结束");
                connection.files(sftp -> {
                    String path = args.getString("path");
                    if (request == DOWNLOAD) {
                        try (OutputStream out = getContentResolver().openOutputStream(uri, "w")) {
                            sftp.get(path.replace("\\","\\\\").replace("*","\\*").replace("?","\\?"), out);
                        }
                    } else {
                        String name = args.getString("name");
                        if (!name.matches("[^/\\\\*?\\p{Cntrl}]+") || name.equals(".") || name.equals(".."))
                            throw new IllegalArgumentException("文件名无效");
                        sftp.cd(path);
                        try {
                            sftp.lstat(name);
                            throw new IllegalArgumentException("同名文件已存在，请更换名称");
                        } catch (com.jcraft.jsch.SftpException e) {
                            if (e.id != com.jcraft.jsch.ChannelSftp.SSH_FX_NO_SUCH_FILE) throw e;
                        }
                        String tmp = ".rovide-" + java.util.UUID.randomUUID();
                        try (InputStream in = getContentResolver().openInputStream(uri)) {
                            sftp.put(in, tmp);
                            sftp.rename(tmp, name);
                        } finally {
                            try { sftp.rm(tmp); } catch (Exception ignored) {}
                        }
                    }
                    return true;
                });
                emit(id, "result", true);
            } catch (Exception e) { emit(id, "failure", e.getMessage() == null ? "传输失败" : e.getMessage()); }
        });
    }

    @Override public void onBackPressed() {
        view.evaluateJavascript("window.rovideBack?.() || false", result -> {
            if (!"true".equals(result)) moveTaskToBack(true);
        });
    }

    @Override protected void onDestroy() {
        destroyed = true;
        if (serviceRunning) stopService(new Intent(this, SessionService.class));
        for (SshConnection ssh : sessions.values()) ssh.close();
        tasks.shutdownNow();
        view.removeJavascriptInterface("RovideNative");
        view.destroy();
        super.onDestroy();
    }
}
