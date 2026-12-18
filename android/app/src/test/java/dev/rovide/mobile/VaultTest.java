package dev.rovide.mobile;

import java.nio.file.Files;
import java.nio.file.Path;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
import okio.Buffer;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class VaultTest {
    static final String PHRASE = "跨端测试-fixture-v1";
    static final String ID = "11111111-2222-4333-8444-555555555555";
    static final String HOST = "host:" + ID;

    static JSONObject records(String name) throws Exception {
        JSONObject host = new JSONObject().put("id", ID).put("name", name).put("target", "lab.example.org")
                .put("port", 2222).put("username", "demo").put("group", "Studio").put("source","app");
        return new JSONObject().put(HOST, new JSONObject().put("kind","host").put("name",name)
                .put("value",new JSONObject().put("host",host)));
    }

    static JSONObject snapshot(String name) throws Exception {
        return new JSONObject().put("version",1).put("revision",ID)
                .put("records",records(name)).put("deleted",new JSONArray());
    }

    @Test public void authenticatesCiphertextAndPhrase() throws Exception {
        JSONObject data = snapshot("工作站");
        byte[] encoded = VaultCodec.encrypt(data, PHRASE);
        assertTrue(Nutstore.equal(data, VaultCodec.decrypt(encoded, PHRASE)));
        assertThrows(javax.crypto.AEADBadTagException.class, () -> VaultCodec.decrypt(encoded, PHRASE+"!"));
        JSONObject tampered = new JSONObject(new String(encoded, java.nio.charset.StandardCharsets.UTF_8));
        JSONArray bytes = tampered.getJSONArray("ciphertext");
        bytes.put(4,bytes.getInt(4)^1);
        assertThrows(javax.crypto.AEADBadTagException.class, () -> VaultCodec.decrypt(
                tampered.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8),PHRASE));
        Path fixture = Path.of("../../fixtures/android-vault-v1.json");
        if ("1".equals(System.getenv("ROVIDE_GENERATE_FIXTURE"))) Files.write(fixture,encoded);
        assertTrue(Nutstore.equal(data,VaultCodec.decrypt(Files.readAllBytes(fixture), PHRASE)));
        byte[] windows = Files.readAllBytes(Path.of("../../fixtures/windows-vault-v1.json"));
        assertTrue(Nutstore.equal(data,VaultCodec.decrypt(windows, PHRASE)));
    }

    @Test public void routesAndDirectory() throws Exception {
        JSONObject data = snapshot("work");
        JSONObject host=data.getJSONObject("records").getJSONObject(HOST).getJSONObject("value").getJSONObject("host");
        JSONObject route=new JSONObject().put("name","FRP").put("port",50002).put("target","relay.example.org").put("jumpHosts",new JSONArray());
        JSONObject ws=new JSONObject().put("routeName","LAN").put("directory","/data").put("routes",new JSONArray().put(route)).put("sftp","auto");
        host.put("workspace",ws);
        VaultCodec.validate(data);
        route.put("port",0);
        assertThrows(IllegalArgumentException.class,()->VaultCodec.validate(data));
        route.put("port",50002);
        ws.put("directory","relative");
        assertThrows(IllegalArgumentException.class,()->VaultCodec.validate(data));
    }

    @Test public void detectsEditsAndDeletes() throws Exception {
        JSONObject state = new JSONObject().put("records",records("phone")).put("baseline",records("base"));
        JSONObject remote = snapshot("desktop");
        JSONObject plan = Nutstore.merge(state,remote,new JSONObject());
        assertEquals("冲突",plan.getJSONArray("changes").getJSONObject(0).getString("action"));
        JSONObject local = Nutstore.merge(state,remote,new JSONObject().put(HOST,"local"));
        assertTrue(Nutstore.equal(records("phone"),local.getJSONObject("snapshot").getJSONObject("records")));
        state.put("records",new JSONObject());
        assertEquals("冲突",Nutstore.merge(state,remote,new JSONObject()).getJSONArray("changes").getJSONObject(0).getString("action"));
        state.put("baseline",records("desktop"));
        JSONObject deleted = Nutstore.merge(state,remote,new JSONObject()).getJSONObject("snapshot");
        assertEquals(HOST, deleted.getJSONArray("deleted").get(0));
        assertEquals(0, deleted.getJSONObject("records").length());
        assertThrows(IllegalArgumentException.class,()->VaultCodec.validate(
                remote.put("deleted",new JSONArray().put(HOST))));
    }

    static class Memory implements Nutstore.Store {
        JSONObject state;
        Memory(String name) throws Exception {
            state=new JSONObject().put("baseline",new JSONObject())
                    .put("records",name==null?new JSONObject():records(name));
        }
        public JSONObject read() throws Exception { return new JSONObject(state.toString()); }
        public void save(JSONObject obj){state=obj;}
    }

    static JSONObject account() throws Exception {
        return new JSONObject().put("account","demo").put("appPassword","app-test").put("phrase",PHRASE);
    }

    @Test public void initializesThenDownloadsThroughWebdav() throws Exception {
        try (MockWebServer web = new MockWebServer()) {
            web.start();
            String url = web.url("/dav/rovide/").toString();
            Memory device=new Memory("phone");
            Nutstore sync = new Nutstore(device,url);
            web.enqueue(new MockResponse().setResponseCode(404));
            assertEquals("上传",sync.preview(account()).getJSONObject(0).getString("action"));
            assertEquals("/dav/rovide/vault.enc",web.takeRequest().getPath());
            for(int code:new int[]{201,201,412,204,201})web.enqueue(new MockResponse().setResponseCode(code));
            java.util.concurrent.FutureTask<Boolean> commit = new java.util.concurrent.FutureTask<>(()->{
                sync.commit(new JSONObject());return true;
            });
            new Thread(commit).start();
            assertEquals("MKCOL",web.takeRequest(5,java.util.concurrent.TimeUnit.SECONDS).getMethod());
            assertEquals("*",web.takeRequest().getHeader("If-None-Match"));
            assertEquals("*",web.takeRequest().getHeader("If-None-Match"));
            assertEquals("DELETE",web.takeRequest().getMethod());
            RecordedRequest put=web.takeRequest();
            assertEquals("*",put.getHeader("If-None-Match"));
            Buffer encrypted=put.getBody();
            assertFalse(encrypted.clone().readUtf8().contains("lab.example.org"));
            web.enqueue(new MockResponse().setBody(encrypted.clone()));
            assertTrue(commit.get(10,java.util.concurrent.TimeUnit.SECONDS));
            Memory second = new Memory(null);
            Nutstore download = new Nutstore(second,url);
            web.enqueue(new MockResponse().setBody(encrypted.clone()));
            assertEquals("下载",download.preview(account()).getJSONObject(0).getString("action"));
            download.commit(new JSONObject());
            assertTrue(Nutstore.equal(device.state.get("records"),second.state.get("records")));
        }
    }

    @Test public void refusesStaleRevision() throws Exception {
        try(MockWebServer web=new MockWebServer()){
            web.start();
            Memory device = new Memory("phone");
            Nutstore sync = new Nutstore(device,web.url("/dav/rovide/").toString());
            web.enqueue(new MockResponse().setHeader("ETag","\"a\"")
                    .setBody(new Buffer().write(VaultCodec.encrypt(snapshot("desktop"),PHRASE))));
            sync.preview(account());
            assertThrows(IllegalArgumentException.class,()->sync.commit(new JSONObject()));
            for(int code:new int[]{201,412,204,412})web.enqueue(new MockResponse().setResponseCode(code));
            assertThrows(IllegalStateException.class,()->sync.commit(new JSONObject().put(HOST,"local")));
            assertEquals(0,device.state.getJSONObject("baseline").length());
        }
    }

    @Test public void sendsBareNutstoreRevisionExactlyAndStopsOnRace() throws Exception {
        for (String tag : new String[]{"", "*", "W/\"a\"", "\"a\", \"b\"", "a b", "x\r\nx"})
            assertFalse(Nutstore.validRevision(tag));
        try(MockWebServer web=new MockWebServer()){
            web.start();
            Memory device = new Memory("phone");
            Nutstore sync = new Nutstore(device,web.url("/dav/rovide/").toString());
            web.enqueue(new MockResponse().setHeader("ETag","abc_12-34")
                    .setBody(new Buffer().write(VaultCodec.encrypt(snapshot("desktop"),PHRASE))));
            sync.preview(account());
            for(int code:new int[]{201,412,204,412})web.enqueue(new MockResponse().setResponseCode(code));
            assertThrows(IllegalStateException.class,()->sync.commit(new JSONObject().put(HOST,"local")));
            assertEquals(5,web.getRequestCount());
            for(int i=0;i<4;i++)web.takeRequest();
            assertEquals("abc_12-34",web.takeRequest().getHeader("If-Match"));
            assertEquals(0,device.state.getJSONObject("baseline").length());
        }
    }

    @Test public void historyUsesIndependentConditionalFile() throws Exception {
        try(MockWebServer web=new MockWebServer()){
            web.start();
            Nutstore sync=new Nutstore(new Memory(null),web.url("/dav/rovide/").toString());
            web.enqueue(new MockResponse().setResponseCode(404));
            assertEquals("",sync.historyBlob(account()).getString("body"));
            assertEquals("/dav/rovide/history-v1.enc",web.takeRequest().getPath());
            web.enqueue(new MockResponse().setResponseCode(201));
            web.enqueue(new MockResponse().addHeader("ETag","\"1\"").setBody("RVH1.test"));
            JSONObject revision=sync.historyBlob(account().put("payload","RVH1.test"));
            assertEquals("\"1\"",revision.getString("revision"));
            assertEquals("*",web.takeRequest().getHeader("If-None-Match"));
            assertEquals("GET",web.takeRequest().getMethod());
            web.enqueue(new MockResponse().setResponseCode(412));
            try {
                sync.historyBlob(account().put("payload","RVH1.test").put("revision","\"1\""));
                fail("stale revision accepted");
            } catch(IllegalStateException expected) {assertEquals("\"1\"",web.takeRequest().getHeader("If-Match"));}
        }
    }
}
