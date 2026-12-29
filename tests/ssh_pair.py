"""Run after installing asyncssh. Add --android after building mobile web assets."""
import sys,asyncio,tempfile,os,pathlib

import asyncssh
async def run():
 with tempfile.TemporaryDirectory() as tmp:
  root=pathlib.Path(tmp)
  client=asyncssh.generate_private_key('ssh-ed25519')
  server=asyncssh.generate_private_key('ssh-ed25519')
  (root/'client').write_bytes(client.export_private_key())
  (root/'client.pub').write_bytes(client.export_public_key())
  class Server(asyncssh.SSHServer):
   def public_key_auth_supported(self):return True
   def validate_public_key(self,user,key):return user=='dev' and key==client.convert_to_public()
  def handle(p):
   p.stdout.write('AUTHENTICATED')
   p.exit(0)
  async with asyncssh.listen('127.0.0.1',0,server_factory=Server,server_host_keys=[server],process_factory=handle) as listener:
   port=listener.get_port()
   (root/'known').write_bytes(f'[127.0.0.1]:{port} '.encode()+server.export_public_key())
   if '--android' in sys.argv:
    gradle=os.getenv('GRADLE','android/gradlew')
    args=[gradle,'-p','android','--offline','testDebugUnitTest','--tests','*LoginTest','--rerun-tasks']
   else:
    args=['cargo','test','--locked','--manifest-path','src-tauri/Cargo.toml','--lib','pair_loopback','--','--ignored']
   proc=await asyncio.create_subprocess_exec(*args,env=dict(os.environ,ROVIDE_LOOP=tmp,ROVIDE_PORT=str(port)))
   assert await proc.wait()==0
asyncio.run(run())