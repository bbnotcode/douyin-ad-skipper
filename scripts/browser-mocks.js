// Test-only media, Chrome storage and API fixtures; no requests leave the browser.
(() => {
  const videoId='7669344658548047311';
  const initial={enabled:true,communityConsentGranted:true,communityConsentPrompted:true,communityEnabled:true,localSegments:{[videoId]:[{start:10,end:40,createdAt:1,category:'sponsor',previewed:false}]}};
  const data=JSON.parse(sessionStorage.getItem('testData')||JSON.stringify(initial));
  const listeners=[];
  const get=(keys,values)=>keys===null?structuredClone(values):typeof keys==='string'?{[keys]:structuredClone(values[keys])}:Array.isArray(keys)?Object.fromEntries(keys.map(key=>[key,structuredClone(values[key])])):Object.fromEntries(Object.entries(keys).map(([key,fallback])=>[key,structuredClone(values[key]??fallback)]));
  let messageListener;
  window.chrome={runtime:{id:'test-extension',onMessage:{addListener:(fn)=>{messageListener=fn}},sendMessage:(message)=>new Promise(resolve=>messageListener(message,{id:'test-extension'},resolve)),getManifest:()=>({version:'0.9.1'}),openOptionsPage:()=>{}},storage:{
    local:{get:async(keys)=>get(keys,data),set:async(values)=>{
      const changes=Object.fromEntries(Object.entries(values).map(([key,value])=>[key,{oldValue:data[key],newValue:structuredClone(value)}]));
      Object.assign(data,structuredClone(values));sessionStorage.setItem('testData',JSON.stringify(data));
      for(const listener of listeners)listener(changes,'local');
    },remove:async(keys)=>{for(const key of Array.isArray(keys)?keys:[keys])delete data[key]}},
    sync:{get:async()=>({communityContributorId:'123e4567-e89b-12d3-a456-426614174000'}),set:async()=>{}},
    onChanged:{addListener:(listener)=>listeners.push(listener),removeListener:(listener)=>{const index=listeners.indexOf(listener);if(index>=0)listeners.splice(index,1)}},
  }};
  window.testCloud=JSON.parse(sessionStorage.getItem('testCloud')||'[]');
  window.testRequests=[];
  window.testSubmitIds=[];
  window.testQueryWaiters=[];
  window.testClockOffset=0;
  window.testTicks={};
  const realInterval=window.setInterval.bind(window);
  window.setInterval=(callback,ms,...args)=>realInterval(()=>{window.testTicks[ms]=(window.testTicks[ms]||0)+1;callback(...args)},ms);
  const realNow=Date.now.bind(Date);
  Date.now=()=>realNow()+window.testClockOffset;
  window.fetch=async(url,options={})=>{
    const parsed=new URL(url);window.testRequests.push({path:parsed.pathname,method:options.method||'GET'});
    if(parsed.pathname==='/v1/me/segments'){
      const offset=Number(parsed.searchParams.get('cursor')||0),limit=Number(parsed.searchParams.get('limit')||500);
      return Response.json({segments:window.testCloud.slice(offset,offset+limit),nextCursor:offset+limit<window.testCloud.length?String(offset+limit):null,stats:{submittedCount:window.testCloud.length,contributedSeconds:window.testCloud.length*30}});
    }
    if(options.method==='POST'&&parsed.pathname==='/v1/segments'){
      const body=JSON.parse(options.body);
      window.testSubmitIds.push(body.clientRequestId);
      const existing=window.testCloud.find((item)=>item.requestId===body.clientRequestId);
      const segment=existing||{...body,id:crypto.randomUUID(),ownedByMe:true,status:'trusted',createdAt:realNow(),requestId:body.clientRequestId};
      if(!existing)window.testCloud.push(segment);
      sessionStorage.setItem('testCloud',JSON.stringify(window.testCloud));
      if(window.testLoseFirstSubmitResponse){window.testLoseFirstSubmitResponse=false;throw new Error('模拟服务器保存后响应丢失')}
      return Response.json({segment});
    }
    const snapshot=structuredClone(window.testCloud);
    if(window.testDelayNextQuery){
      window.testDelayNextQuery=false;
      return new Promise((resolve)=>window.testQueryWaiters.push(()=>resolve(Response.json({segments:snapshot}))));
    }
    return Response.json({segments:snapshot});
  };
  document.addEventListener('DOMContentLoaded',()=>{
    const video=document.querySelector('video');if(!video)return;
    let currentTime=0,paused=true;
    Object.defineProperties(video,{currentTime:{get:()=>currentTime,set:(value)=>{currentTime=value}},duration:{get:()=>120},paused:{get:()=>paused},seeking:{get:()=>false}});
    video.play=async()=>{paused=false;video.dispatchEvent(new Event('play',{bubbles:true}))};
    video.pause=()=>{paused=true};
    window.testVideo=video;
  });
})();
