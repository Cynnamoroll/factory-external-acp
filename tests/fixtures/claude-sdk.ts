import { writeFile } from 'node:fs/promises';

const flags = ['restricted', 'safe-mode', 'no-chrome', 'disable-slash-commands', 'permission-mode', 'resume',
  'session-id', 'model', 'effort', 'strict-mcp-config', 'tools', 'setting-sources', 'include-partial-messages'];

export async function installPeer(binaryPath: string, log: string, scenario: string) {
  await writeFile(log, '');
  await writeFile(binaryPath, `#!${process.execPath}
const fs = require('node:fs'), args = process.argv.slice(2), scenario = ${JSON.stringify(scenario)};
const record = value => fs.appendFileSync(${JSON.stringify(log)}, value+'\\n');
if (args[0] === '--version') { console.log('2.1.355 (Claude Code)'); process.exit(0); }
if (args[0] === '--help') { console.log(${JSON.stringify('Usage: claude\n'+flags.map(x=>'  --'+x).join('\n'))}); process.exit(0); }
const option = key => args.find(x=>x.startsWith(key+'='))?.slice(key.length+1) ?? (args.includes(key)?args[args.indexOf(key)+1]:undefined);
const session_id = option('--session-id') ?? option('--resume');
record(option('--resume') ? 'resume' : 'new');
if (!args.includes('--restricted') || !args.includes('--strict-mcp-config') || !args.includes('--safe-mode') ||
    process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.DISABLE_AUTOUPDATER!=='1') process.exit(13);
const send = x => console.log(JSON.stringify(x));
const model = 'claude-test-1';
let callback;
let stopCallback;
const requestedEffort = option('--effort');
if (requestedEffort) record('effort:' + requestedEffort);
const finish = uuid => send({type:'result',subtype:'success',session_id,is_error:false,result:'OK',
    user_message_uuid:scenario==='stale'?'old':uuid,
    usage:{input_tokens:3,output_tokens:2,cache_read_input_tokens:5},
    permission_denials:scenario==='denied'?[{tool_name:'Write',tool_use_id:'w',tool_input:{}}]:[]});
require('node:readline').createInterface({input:process.stdin}).on('line',line=>{
  const msg=JSON.parse(line);
  if(msg.type==='control_request'){
    const k=msg.request.subtype;
    if(k==='initialize'){
      callback=msg.request.hooks?.PreToolUse?.[0]?.hookCallbackIds?.[0];
      stopCallback=msg.request.hooks?.Stop?.[0]?.hookCallbackIds?.[0];
    }
    record(k);
    const levels=scenario==='effort-unsupported'?['low']:['low','medium','high','xhigh','max'];
    const response=k==='initialize'?{models:[{value:'test',displayName:'Test 1',resolvedModel:model,supportsEffort:true,supportedEffortLevels:levels}],commands:[],agents:[],
      hooks_applied:scenario!=='hooks',hook_on_failure_supported:true}:
      k==='set_permission_mode'?{mode:scenario==='missing'?undefined:'acceptEdits'}:
      k==='get_context_usage'?{model:scenario==='wrong'?'other':model}:{};
    send({type:'control_response',response:{subtype:'success',request_id:msg.request_id,response}});
    return;
  }
  if(msg.type==='control_response'){
    const data=msg.response.response;
    record(data?.decision??data?.behavior??'ok');
    if(data?.updatedPermissions)record('updatedPermissions');
    finish(msg.response.request_id);
    return;
  }
  if(msg.type!=='user')return;
  record('prompt');
  if(scenario==='wait')return;
  if(!session_id || session_id!==msg.session_id)process.exit(11);
  if(scenario==='mixed')send({type:'command_lifecycle',session_id});
  send({type:'system',subtype:'init',session_id,cwd:process.cwd(),model,permissionMode:scenario==='drift'?'plan':'acceptEdits'});
  if(['hook','permission','permission-allow','permission-deny','permission-search','permission-ineligible','effort-pre-downgrade'].includes(scenario)){
    const input=scenario==='effort-pre-downgrade'
      ?{hook_event_name:'PreToolUse',session_id,cwd:process.cwd(),tool_name:'Read',tool_input:{},effort:{level:'medium'}}
      :{hook_event_name:'PreToolUse',session_id,cwd:process.cwd(),tool_name:'Bash',tool_input:{}};
    const canUse = scenario==='permission'
      ?{subtype:'can_use_tool',tool_name:'Write',input:{},tool_use_id:'w'}
      :scenario==='permission-search'
        ?{subtype:'can_use_tool',tool_name:'Grep',input:{pattern:'x'},tool_use_id:'w'}
        :scenario==='permission-ineligible'
          ?{subtype:'can_use_tool',tool_name:'Bash',input:{command:'ls'},tool_use_id:'w'}
          :{subtype:'can_use_tool',tool_name:'Write',input:{file_path:process.cwd()+'/ok.txt'},tool_use_id:'w'};
    send({type:'control_request',request_id:msg.uuid,request:scenario.startsWith('permission')?canUse:
      {subtype:'hook_callback',callback_id:callback,input,tool_use_id:'w'}});
    return;
  }
  if(scenario==='edit'&&!option('--resume')){
    send({type:'assistant',session_id,message:{model,content:[{type:'tool_use',name:'Write',id:'w'}]}});
    fs.writeFileSync('sample.txt','fixture');
    send({type:'user',session_id,message:{content:[{type:'tool_result',tool_use_id:'w',is_error:false}]}});
  }
  if(['stream','stop','mixed'].includes(scenario)){
    const event=event=>send({type:'stream_event',session_id,event});
    event({type:'message_start',message:{model,id:'m'}});
    event({type:'content_block_start',index:1,content_block:{type:'text',text:''}});
    for(const text of ['O','K'])event({type:'content_block_delta',index:1,delta:{type:'text_delta',text}});
    if(scenario==='stop')return;
    if(scenario==='mixed'){
      const frame={type:'assistant',session_id,uuid:'a',message:{model,id:'m',content:[{type:'text',text:'OK!'}]}};
      send({...frame,parent_tool_use_id:'child'});
      send({...frame,message:{...frame.message,model:'<synthetic>'}});
      send({type:'user',session_id,isReplay:true,message:{content:[{type:'tool_result',tool_use_id:'old',is_error:true}]}});
      send(frame);
      send(frame);
    }
  }
  if(scenario==='broken')console.log('invalid JSON');
  if(scenario==='os')send({type:'user',session_id,message:{content:[{type:'tool_result',is_error:true,tool_use_id:'r',content:'EACCES: permission denied'}]}});
  send({type:'assistant',uuid:'b',session_id:scenario==='foreign'?'other':session_id,message:{model,id:'m',content:[{type:'text',text:'OK'}]}});
  if(stopCallback && scenario!=='effort-missing-stop'){
    const level=scenario==='effort-downgrade'?'medium':requestedEffort;
    send({type:'control_request',request_id:msg.uuid,request:{subtype:'hook_callback',callback_id:stopCallback,
      input:{hook_event_name:'Stop',stop_hook_active:false,session_id,cwd:process.cwd(),effort:{level}}}});
    return;
  }
  finish(msg.uuid);
});
`, { mode: 0o755 });
}
