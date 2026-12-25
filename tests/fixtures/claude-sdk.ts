import { writeFile } from 'node:fs/promises';

const flags = ['restricted', 'safe-mode', 'no-chrome', 'disable-slash-commands', 'permission-mode', 'resume',
  'session-id', 'model', 'effort', 'strict-mcp-config', 'tools', 'setting-sources', 'include-partial-messages'];

// The log holds only fixed labels. Prompt text and HOME go to `<log>.prompt` and `<log>.home`.
// `permission-withdraw` cancels its first request once the test creates `<log>.withdraw`.
export async function installPeer(binaryPath: string, log: string, scenario: string) {
  await writeFile(log, '');
  await writeFile(binaryPath, `#!${process.execPath}
const fs = require('node:fs'), args = process.argv.slice(2), scenario = ${JSON.stringify(scenario)};
const log = ${JSON.stringify(log)};
const record = value => fs.appendFileSync(log, value+'\\n');
if (args[0] === '--version') { console.log('2.1.355 (Claude Code)'); process.exit(0); }
if (args[0] === '--help') { console.log(${JSON.stringify('Usage: claude\n'+flags.map(x=>'  --'+x).join('\n'))}); process.exit(0); }
const option = key => args.find(x=>x.startsWith(key+'='))?.slice(key.length+1) ?? (args.includes(key)?args[args.indexOf(key)+1]:undefined);
const session_id = option('--session-id') ?? option('--resume');
record(option('--resume') ? 'resume' : 'new');
fs.writeFileSync(log+'.home', process.env.HOME ?? '');
if (!args.includes('--restricted') || !args.includes('--strict-mcp-config') || !args.includes('--safe-mode') ||
    process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.DISABLE_AUTOUPDATER!=='1') process.exit(13);
const send = x => console.log(JSON.stringify(x));
const model = ['test','claude-test-1'].includes(option('--model')) ? 'claude-test-1' : 'claude-default-1';
let callback;
let stopCallback;
let promptId;
let asked;
const failed = scenario.endsWith('-error');
const denials = scenario.startsWith('denied') ? [{tool_name:'Write',tool_use_id:'w',tool_input:{}}] : [];
const requestedEffort = option('--effort');
if (requestedEffort) record('effort:' + requestedEffort);
const finish = () => send({type:'result',session_id,is_error:failed,
    ...(failed?{subtype:'error_during_execution',errors:['fixture']}:{subtype:'success',result:'OK'}),
    stop_reason:scenario==='refusal'?'refusal':'end_turn',
    user_message_uuid:scenario==='stale'?'old':promptId,
    usage:{input_tokens:3,output_tokens:2,cache_read_input_tokens:5},
    permission_denials:denials});
const end = () => {
  if(!stopCallback || failed || scenario==='effort-missing-stop')return finish();
  const level=scenario.endsWith('downgrade')?'medium':requestedEffort;
  send({type:'control_request',request_id:'stop',request:{subtype:'hook_callback',callback_id:stopCallback,
    input:{hook_event_name:'Stop',stop_hook_active:false,session_id,cwd:process.cwd(),effort:{level}}}});
};
const ask = (tool_name,input,tool_use_id='w') => {
  asked={tool_name,tool_use_id,tool_input:input};
  send({type:'control_request',request_id:tool_use_id,request:{subtype:'can_use_tool',tool_name,input,tool_use_id}});
};
const hook = (tool_name,tool_input,level) => {
  asked={tool_name,tool_use_id:'w',tool_input};
  send({type:'control_request',request_id:'w',request:{subtype:'hook_callback',callback_id:callback,tool_use_id:'w',
    input:{hook_event_name:'PreToolUse',session_id,cwd:process.cwd(),tool_name,tool_input,tool_use_id:'w',effort:{level}}}});
};
const file = name => ({file_path:process.cwd()+'/'+name});
const reply = () => {
  send({type:'assistant',uuid:'b',session_id:scenario==='foreign'?'other':session_id,message:{model,id:'m',content:[{type:'text',text:'OK'}]}});
  end();
};
const actions = {
  hook:()=>hook('Bash',{}),
  settings:()=>hook('Write',file('.claude/settings.local.json')),
  'settings-link':()=>hook('Write',file('alias/../settings.json')),
  'effort-pre-downgrade':()=>hook('Read',{},'medium'),
  permission:()=>ask('Write',{}),
  'permission-allow':()=>ask('Write',file('ok.txt')),
  'permission-deny':()=>ask('Write',file('ok.txt')),
  'permission-deny-downgrade':()=>ask('Write',file('ok.txt')),
  'permission-deny-error':()=>ask('Write',file('ok.txt')),
  'permission-search':()=>ask('Grep',{pattern:'x'}),
  'permission-ineligible':()=>ask('Bash',{command:'ls'}),
  'permission-settings':()=>ask('Edit',file('.claude/settings.json')),
  'permission-withdraw':()=>{
    ask('Write',file('first.txt'),'withdrawn');
    const poll=setInterval(()=>{
      if(!fs.existsSync(log+'.withdraw'))return;
      clearInterval(poll);
      send({type:'control_cancel_request',request_id:'withdrawn'});
    },10);
  },
};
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
    const response=k==='initialize'?{models:[{value:'test',displayName:'Test 1',resolvedModel:'claude-test-1',supportsEffort:true,supportedEffortLevels:levels}],commands:[],agents:[],
      hooks_applied:scenario!=='hooks',hook_on_failure_supported:true}:
      k==='set_permission_mode'?{mode:scenario==='missing'?undefined:'acceptEdits'}:
      k==='get_context_usage'?{model:scenario==='wrong'?'other':model}:
      k==='get_settings'&&scenario!=='effort-unreported'?{applied:{model,effort:scenario==='effort-capped'?'medium':requestedEffort??null}}:{};
    send({type:'control_response',response:{subtype:'success',request_id:msg.request_id,response}});
    return;
  }
  if(msg.type==='control_response'){
    const id=msg.response.request_id;
    const data=msg.response.response;
    const answer=data?.decision??data?.behavior??'ok';
    record(answer);
    if(data?.updatedPermissions)record('updatedPermissions');
    if(id==='stop')return finish();
    if(answer==='deny'||answer==='block')denials.push(asked);
    if(id==='withdrawn')return ask('Write',file('second.txt'));
    if(scenario==='edit'&&answer==='ok'){
      fs.writeFileSync('sample.txt','fixture');
      record('edited');
      send({type:'user',session_id,message:{content:[{type:'tool_result',tool_use_id:'w',is_error:false}]}});
      return reply();
    }
    return end();
  }
  if(msg.type!=='user')return;
  record('prompt');
  promptId=msg.uuid;
  fs.writeFileSync(log+'.prompt',JSON.stringify(msg.message.content));
  if(scenario==='wait')return;
  if(!session_id || session_id!==msg.session_id)process.exit(11);
  if(scenario==='mixed')send({type:'command_lifecycle',session_id});
  send({type:'system',subtype:'init',session_id,cwd:process.cwd(),model,permissionMode:scenario==='drift'?'plan':'acceptEdits'});
  if(actions[scenario])return actions[scenario]();
  if(scenario==='edit'&&!option('--resume')){
    send({type:'assistant',session_id,message:{model,content:[{type:'tool_use',name:'Write',id:'w'}]}});
    return hook('Write',file('sample.txt'),requestedEffort);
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
  reply();
});
`, { mode: 0o755 });
}
