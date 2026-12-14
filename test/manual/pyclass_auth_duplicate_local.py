import os,sys,subprocess,time,json,urllib.request,urllib.error,uuid,html,re,asyncio,base64,hmac,hashlib
from pathlib import Path
from tempfile import TemporaryDirectory
import psycopg
from psycopg.types.json import Jsonb
from aiosmtpd.controller import Controller
from urllib.parse import urlparse,parse_qs
from email import message_from_bytes, policy

# Only synthetic users, an ephemeral database and loopback services. Do not run as root.
workspace=TemporaryDirectory(prefix="pyclass-auth-")
root=Path(workspace.name)
pg_bin=Path(os.environ["PYCLASS_TEST_PG_BIN"]).resolve()
auth_dir=Path(os.environ["PYCLASS_TEST_AUTH_DIR"]).resolve()
env={**os.environ,"LC_ALL":"C"}
if os.getenv("PYCLASS_TEST_PG_LIB"):
 env["LD_LIBRARY_PATH"]=os.environ["PYCLASS_TEST_PG_LIB"]
data=root/('pgdata-'+uuid.uuid4().hex[:6]);pg_port=5483
auth_port=9903;site='http://127.0.0.1:9914';auth_url=f'http://127.0.0.1:{auth_port}'
db=f'postgresql://postgres@127.0.0.1:{pg_port}/postgres?sslmode=disable'
messages=[]
class Mail:
 async def handle_DATA(self, server,session,envelope):
  messages.append((envelope.rcpt_tos,envelope.content))
  return '250 OK'

def run(*args,**kw):
 return subprocess.run(args,env=env,check=True,**kw)
def call(url,payload=None,token=None):
 req=urllib.request.Request(auth_url+url,data=(json.dumps(payload).encode() if payload is not None else None),headers={'Content-Type':'application/json',**({'Authorization':'Bearer '+token} if token else {})})
 try:
  with urllib.request.urlopen(req,timeout=5) as res:return res.status,json.load(res)
 except urllib.error.HTTPError as e:return e.code,json.load(e)
def confirm_payload(mail, password):
 return {'email':mail,'password':password,'data':{'full_name':'Ficticio nuevo'}}
def wait_mail(n):
 for _ in range(30):
  if len(messages)>=n:return
  time.sleep(.1)
 assert len(messages)>=n, 'No test email was captured'
def check(ok,desc):
 assert ok,desc
 print('OK:',desc,flush=True)

run(str(pg_bin/'initdb'),'-D',str(data),'-U','postgres','-A','trust','--no-locale','-E','UTF8',stdout=subprocess.DEVNULL)
run(str(pg_bin/'pg_ctl'),'-D',str(data),'-l',str(root/'pg.log'),'-o',f'-h 127.0.0.1 -p {pg_port} -c unix_socket_directories=','-w','start',stdout=subprocess.DEVNULL)
server=None;smtp=None
try:
 with psycopg.connect(db,autocommit=True) as c:
  c.execute('create schema auth')
  c.execute('alter role postgres set search_path to auth, public')
 smtp=Controller(Mail(),hostname='127.0.0.1',port=2527);smtp.start()
 secret=uuid.uuid4().hex+uuid.uuid4().hex
 aenv={**env,'API_EXTERNAL_URL':auth_url,'GOTRUE_API_HOST':'127.0.0.1','GOTRUE_API_PORT':str(auth_port),'GOTRUE_DB_DRIVER':'postgres','GOTRUE_DB_DATABASE_URL':db,'GOTRUE_DB_NAMESPACE':'auth','GOTRUE_DB_MIGRATIONS_PATH':str(auth_dir/'migrations'),'GOTRUE_SITE_URL':site,'GOTRUE_URI_ALLOW_LIST':site+'/auth/email-confirm,'+site+'/auth/password-reset','GOTRUE_JWT_SECRET':secret,'GOTRUE_JWT_AUD':'authenticated','GOTRUE_JWT_DEFAULT_GROUP_NAME':'authenticated','GOTRUE_JWT_EXP':'3600','GOTRUE_EXTERNAL_EMAIL_ENABLED':'true','GOTRUE_DISABLE_SIGNUP':'false','GOTRUE_MAILER_AUTOCONFIRM':'false','GOTRUE_SMTP_HOST':'127.0.0.1','GOTRUE_SMTP_PORT':'2527','GOTRUE_SMTP_ADMIN_EMAIL':'noreply@example.test','GOTRUE_SMTP_SENDER_NAME':'PyClass local','GOTRUE_SMTP_MAX_FREQUENCY':'0s','GOTRUE_RATE_LIMIT_EMAIL_SENT':'100','GOTRUE_MAILER_URLPATHS_CONFIRMATION':'/verify','GOTRUE_MAILER_URLPATHS_RECOVERY':'/verify'}
 subprocess.run([str(auth_dir/"auth"),"migrate"],cwd=auth_dir,env=aenv,check=True,stdout=subprocess.DEVNULL)
 with (root/'auth.log').open('wb') as log:
  server=subprocess.Popen([str(auth_dir/'auth'),'serve'],cwd=auth_dir,env=aenv,stdout=log,stderr=log)
  for _ in range(80):
   if server.poll() is not None:raise RuntimeError((root/'auth.log').read_text()[-3000:])
   try:
    if call('/health')[0]==200:break
   except OSError:pass
   time.sleep(.15)
  else: raise RuntimeError((root/'auth.log').read_text()[-3000:])

 google='google-existing@example.test';fresh='fresh@example.test';existing=uuid.uuid4();password='Fictional-Password-728!'
 enc=lambda obj:base64.urlsafe_b64encode(json.dumps(obj,separators=(',',':')).encode()).decode().rstrip('=')
 signed=enc({'alg':'HS256','typ':'JWT'})+'.'+enc({'role':'service_role','exp':int(time.time())+300})
 jwt=signed+'.'+base64.urlsafe_b64encode(hmac.new(secret.encode(),signed.encode(),hashlib.sha256).digest()).decode().rstrip('=')
 st,user=call('/admin/users',{'email':google,'email_confirm':True,'user_metadata':{'full_name':'Cuenta Original'}},jwt)
 assert st in (200,201),(st,user)
 existing=uuid.UUID(user['id'])
 with psycopg.connect(db,autocommit=True) as c:
  c.execute("delete from auth.identities where user_id=%s",(existing,))
  c.execute("update auth.users set encrypted_password=null,raw_app_meta_data=%s,last_sign_in_at=now() where id=%s",(Jsonb({'provider':'google','providers':['google']}),existing))
  c.execute("""insert into auth.identities (user_id,provider_id,identity_data,provider,created_at,updated_at,last_sign_in_at)
   values (%s,'fictitious-google-sub',%s,'google',now(),now(),now())""",
   (existing,Jsonb({'sub':'fictitious-google-sub','email':google,'email_verified':True})))
  c.execute('create table public.pyclass_fixture (id uuid primary key references auth.users(id), course text not null)')
  c.execute("insert into public.pyclass_fixture values (%s,'Curso original')",(existing,))
  before=c.execute('select id,email,encrypted_password,raw_user_meta_data,updated_at from auth.users where id=%s',(existing,)).fetchone()
  for address in (google,google.upper()):
   st,resp=call('/signup',confirm_payload(address,password))
   print('Duplicate response:',st,resp.get('error_code'),flush=True)
   check(st in (200,400,422) and not resp.get('access_token') and (st==200 or resp.get('error_code') in ['user_already_exists','email_exists']),'intento con mismo correo (incluye mayúsculas): sin sesión ni alta')
   check(call('/token?grant_type=password',{'email':address,'password':password})[0]>=400,'la contraseña del intento no abre la cuenta de Google')
  time.sleep(.3)
  check(not messages,'no se envió confirmación de alta a la cuenta existente')
  after=c.execute('select id,email,encrypted_password,raw_user_meta_data,updated_at from auth.users where id=%s',(existing,)).fetchone()
  check(before==after,'identificador, contraseña y datos originales sin cambios')
  check(c.execute('select count(*) from auth.users where lower(email)=%s',(google,)).fetchone()[0]==1,'un solo registro en auth.users')
  check(c.execute('select provider from auth.identities where user_id=%s',(existing,)).fetchall()==[('google',)],'una sola identidad: Google')
  check(c.execute('select course from public.pyclass_fixture where id=%s',(existing,)).fetchone()==('Curso original',),'mismo curso de la cuenta de prueba')

  st, resp=call('/signup',confirm_payload(fresh,password))
  check(st==200 and not resp.get('access_token'),'correo nuevo queda pendiente de confirmación')
  wait_mail(1);check(messages[0][0]==[fresh],'correo de confirmación recibido por buzón SMTP local')
  st,resp=call('/token?grant_type=password',{'email':fresh,'password':password})
  check(st>=400 and resp.get('error_code')=='email_not_confirmed','el servidor rechaza ingreso de correo no verificado')
  em=message_from_bytes(messages[0][1],policy=policy.default)
  body=em.get_body(preferencelist=('html','plain')).get_content() if em.is_multipart() else em.get_content()
  url=html.unescape(re.search(r'https?://[^"<>\s]+/verify\?[^"<>\s]+',body).group(0))
  token=parse_qs(urlparse(url).query)['token'][0]
  st,resp=call('/verify',{'token_hash':token,'type':'signup'})
  check(st==200 and bool(resp.get('access_token')),'enlace de confirmación verificable por token')
  check(call('/verify',{'token_hash':token,'type':'signup'})[0]>=400,'el enlace es de un solo uso')
  st,resp=call('/token?grant_type=password',{'email':fresh,'password':password})
  check(st==200 and bool(resp.get('access_token')),'la cuenta confirmada ya puede entrar con contraseña')
  from concurrent.futures import ThreadPoolExecutor
  import threading
  rapid='parallel@example.test'
  latch=threading.Barrier(2)
  def enroll(addr):
   latch.wait()
   return call('/signup',confirm_payload(addr,password))
  with ThreadPoolExecutor(max_workers=2) as pool:
   results=list(pool.map(enroll,(rapid,rapid.upper())))
  check(all(not r.get('access_token') for _,r in results),'ninguna petición simultánea entra antes de verificar')
  check(c.execute('select count(*) from auth.users where lower(email)=%s',(rapid,)).fetchone()[0]==1,'dos altas simultáneas producen un solo usuario')
  check(c.execute("select count(*) from auth.identities where email=%s and provider='email'",(rapid,)).fetchone()[0]==1,'dos altas simultáneas conservan una sola identidad de correo')
  check(call('/token?grant_type=password',{'email':rapid,'password':password})[1].get('error_code')=='email_not_confirmed','el usuario de altas simultáneas queda sin verificar')

finally:
 if server:
  server.terminate()
  try:server.wait(timeout=5)
  except subprocess.TimeoutExpired:server.kill()
 if smtp:smtp.stop()
 subprocess.run([str(pg_bin/'pg_ctl'),'-D',str(data),'-w','stop','-m','fast'],env=env,stdout=subprocess.DEVNULL)
