// An agent that is out of usage takes a break. Its tasks stay where they are, paused, and go on once it works again.
// Plans often open again before the time they gave, so one task tries again every so often, and the others wait for how that goes.
const MIN=60e3,STEPS=[15*MIN,30*MIN,60*MIN],TRY=5*MIN;
export function createRest({getState,nameFor,until=()=>null,busy=()=>false,now=()=>Date.now()}){
  const all=()=>getState().rests||={},of=agent=>getState().rests?.[agent];
  const clock=at=>new Date(at).toLocaleString('en-US',{weekday:'short',hour:'numeric',minute:'2-digit'});
  // A task ran into the limit. Two that were under way together count as one.
  function hit(agent,began=now()){
    const was=of(agent),fails=was&&began<was.since?was.fails:(was?.fails||0)+1,known=until(agent);let at=now()+STEPS[Math.min(fails,STEPS.length)-1];
    if(known>now())at=Math.min(at,known+MIN);all()[agent]={fails,since:now(),at};return fails===1&&!was;
  }
  const clear=agent=>{const was=!!of(agent);if(was)delete getState().rests[agent];return was;};
  // A try that is still at work after five minutes means the agent is back.
  const left=agent=>{const r=of(agent);return r?Math.max(0,r.at-now()):0;};
  function open(agent){const r=of(agent);if(!r)return true;if(left(agent))return false;if(r.probe&&busy(r.probe))clear(agent);return true;}
  function trying(agent,id){const r=of(agent);if(r){r.probe=id;r.at=now()+TRY;}}
  function missed(agent){const r=of(agent);if(r){delete r.probe;r.at=now();}} // The try did not even start, so it says nothing about the usage.
  const text=agent=>{const r=of(agent);return !r?'':nameFor(agent)+' is out of usage. '+(r.probe&&busy(r.probe)?'One task is trying it again now.':'The next try is around '+clock(r.at)+'.');};
  return {hit,clear,left,open,trying,missed,text};
}
