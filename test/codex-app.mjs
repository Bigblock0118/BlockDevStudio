// Goes at the top of a stand-in Codex written for its one-shot program. It lets the same stand-in answer as an app-server,
// which the app uses for tasks that change files: each turn runs the stand-in once more and passes on what it said.
export const APP_SERVER=`if(process.argv.includes('app-server')){
  const {spawn}=require('child_process'),out=o=>console.log(JSON.stringify(o)),camel={agent_message:'agentMessage',command_execution:'commandExecution',file_change:'fileChange'};let id='0a1b2c3d-1111-4222-8333-444455556666',cwd='.',b='',more=[];
  process.stdin.on('end',()=>process.exit(0)).on('data',d=>{b+=d;let i;while((i=b.indexOf('\\n'))>=0){const m=JSON.parse(b.slice(0,i));b=b.slice(i+1);
    if(m.method==='initialize')out({id:m.id,result:{}});
    else if(m.method==='thread/start'||m.method==='thread/resume'){cwd=m.params.cwd;more=m.params.threadId?['resume',m.params.threadId]:[];id=m.params.threadId||id;out({id:m.id,result:{thread:{id}}});}
    else if(m.method==='turn/start'){
      const s=m.params.sandboxPolicy;if(s.type!=='workspaceWrite'||s.networkAccess||s.writableRoots.length||!s.excludeSlashTmp||!s.excludeTmpdirEnvVar||m.params.approvalPolicy==='never'||m.params.approvalsReviewer!=='user')process.exit(5);
      out({id:m.id,result:{turn:{id:'t'}}});const shots=m.params.input.filter(x=>x.type==='localImage').map(x=>'--image='+x.path),c=spawn(process.execPath,[__filename,'--ask-for-approval','never','exec','--sandbox','workspace-write',...shots,...more,'-'],{cwd,stdio:['pipe','pipe','inherit']});let t='';
      process.on('SIGTERM',()=>{c.kill();process.exit(1);});
      c.stdout.on('data',d=>t+=d);c.on('close',code=>{for(const l of t.split('\\n').filter(Boolean)){const e=JSON.parse(l);if(e.item)out({method:e.type.replace('.','/'),params:{threadId:id,item:{...e.item,type:camel[e.item.type]||e.item.type}}});}out({method:'turn/completed',params:{threadId:id,turn:{status:code?'failed':'completed',error:code?{message:'stand-in stopped'}:null}}});});
      c.stdin.end(m.params.input.find(x=>x.type==='text').text);
    }else if(m.id)process.exit(1);
  }});return;
}
`;
