// Private, single-owner low-resource deployment. The container is the project
// boundary; Unix UIDs additionally protect web credentials and metadata from it.
import {mkdir,chown,chmod} from 'node:fs/promises';
import {spawn} from 'node:child_process';
if(process.getuid?.()!==0)throw new Error('Supervisor must initialize the volume as root.');
for(const name of ['APP_AUTH_SECRET','APP_LOGIN_PASSWORD','CINDER_WORKER_TOKEN'])if(!process.env[name]||process.env[name].length<(name==='APP_LOGIN_PASSWORD'?12:32))throw new Error('Configure '+name+' before starting.');
await mkdir('/data',{recursive:true});await chmod('/data',0o711);
for(const [folder,uid] of [['app',62000],['project',61001],['agent-state',61001]]){
 await mkdir('/data/'+folder,{recursive:true});await chown('/data/'+folder,0,0);await chmod('/data/'+folder,0o700);await chown('/data/'+folder,uid,uid);
}
const base={PATH:process.env.PATH,NODE_ENV:'production',NEXT_TELEMETRY_DISABLED:'1'};
const children=[];let stopping=false;
function stop(code=0){if(stopping)return;stopping=true;for(const child of children)child.kill('SIGTERM');setTimeout(()=>process.exit(code),1500).unref()}
function launch(args,env,identity={}){const child=spawn('prlimit',['--nproc=128','--',process.execPath,...args],{cwd:'/app',env,stdio:'inherit',...identity});children.push(child);child.on('error',()=>stop(1));child.on('exit',code=>stop(code||1));return child}
launch(['worker/server.mjs'],{...base,PORT:'4097',CINDER_AGENT_UID:'61001',WORKSPACE_ROOT:'/data/project',AGENT_STATE_ROOT:'/data/agent-state',OPENCODE_BINARY:'/agent/node_modules/.bin/opencode',CINDER_WORKER_TOKEN:process.env.CINDER_WORKER_TOKEN,PROJECT_MAX_MB:'256'});
launch(['server.js'],{...base,HOME:'/data/app',PORT:process.env.PORT||'3000',HOSTNAME:'0.0.0.0',NODE_OPTIONS:'--max-old-space-size=96',APP_AUTH_SECRET:process.env.APP_AUTH_SECRET,APP_LOGIN_PASSWORD:process.env.APP_LOGIN_PASSWORD,APP_ORIGIN:process.env.APP_ORIGIN,APP_DATA_DIR:'/data/app',OPENCODE_SERVER_URL:'http://127.0.0.1:4097',OPENCODE_SERVER_USERNAME:'opencode',OPENCODE_SERVER_PASSWORD:process.env.CINDER_WORKER_TOKEN,OPENCODE_CONNECTION_KIND:'gateway',OPENCODE_PROJECT_DIRECTORY:'/data/project',OPENCODE_FREE_TERMS_VERIFIED:process.env.OPENCODE_FREE_TERMS_VERIFIED||'false',PROJECT_NAME:process.env.PROJECT_NAME||'My workspace'}, {uid:62000,gid:62000});
process.on('SIGTERM',()=>stop());process.on('SIGINT',()=>stop());
