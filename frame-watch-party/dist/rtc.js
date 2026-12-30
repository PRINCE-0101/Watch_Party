// Live camera, microphone and screen sharing for Frame watch parties.
// WebRTC supplies normal media; low-bandwidth camera frames can also travel through the room server.
const rtcState={
 socket:null,me:null,room:null,joined:false,relayAvailable:false,localStream:null,screenStream:null,facing:'user',
 iceServers:[{urls:'stun:stun.l.google.com:19302'}],
 outAV:new Map(),inAV:new Map(),outScreen:new Map(),inScreen:new Map(),pendingIce:new Map(),
 media:{joined:false,mic:false,camera:false,screen:false},spotlight:null,failedConnections:new Set()
};

function rtcToast(text){const t=document.getElementById('toast');if(!t)return;t.textContent=text;t.style.display='block';setTimeout(()=>{if(t.textContent===text)t.style.display='none'},5200)}
function esc(s){return String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot',"'":'&#39;'}[c]))}
function sendRTC(type,data={}){if(rtcState.socket?.readyState===1)rtcState.socket.send(JSON.stringify({type,...data,actionId:crypto.randomUUID()}))}
function member(id){return rtcState.room?.members?.find(x=>x.id===id)}
function isHost(){return !!rtcState.room&&rtcState.room.host===rtcState.me}
function livePeers(){return(rtcState.room?.members||[]).filter(x=>x.id!==rtcState.me&&x.online&&x.media?.joined)}
function mapFor(channel,incoming){return channel==='screen'?(incoming?rtcState.inScreen:rtcState.outScreen):(incoming?rtcState.inAV:rtcState.outAV)}

const css=document.createElement('style');
css.textContent=`
.live-call{margin:18px 0 4px;border:1px solid #303038;background:#17171d;border-radius:14px;padding:13px}.live-call-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.live-call-head strong{font:600 13px 'Space Grotesk',sans-serif;margin-right:auto}.call-controls{display:flex;gap:7px;flex-wrap:wrap}.call-controls button{font-size:11px;padding:8px 10px}.call-controls button.active{background:var(--lime);color:#1b2111;border-color:var(--lime)}.call-controls button.danger{border-color:#6f3d45;color:#ffb4bd}.rtc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-top:12px;transition:.25s}.rtc-grid.cinema{grid-template-columns:repeat(auto-fit,minmax(125px,170px))}.rtc-tile{position:relative;overflow:hidden;background:#09090c;border:1px solid #303038;border-radius:12px;aspect-ratio:16/10;min-height:110px;transition:.2s}.rtc-tile.spotlight{grid-column:span 2;grid-row:span 2;border-color:#879c4e;box-shadow:0 0 0 1px #d3f56b33}.rtc-tile video{width:100%;height:100%;object-fit:cover;background:#080809;transition:opacity .2s}.rtc-tile.camera-off video{opacity:.12}.rtc-tile.local video{transform:scaleX(-1)}.rtc-tile.screen-tile video{object-fit:contain;transform:none;opacity:1}.rtc-label{position:absolute;left:8px;bottom:7px;background:#0b0b0ecc;border:1px solid #ffffff18;border-radius:999px;padding:5px 8px;font-size:10px}.rtc-badges{position:absolute;right:7px;top:7px;display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end}.rtc-badge{background:#0b0b0ecc;border:1px solid #ffffff18;border-radius:999px;padding:4px 6px;font-size:9px}.rtc-host-tools{position:absolute;right:7px;bottom:7px;display:flex;gap:5px;opacity:0;transition:.18s}.rtc-tile:hover .rtc-host-tools{opacity:1}.rtc-host-tools button{font-size:9px;padding:5px 7px;background:#17171de8}.rtc-empty{color:#858590;font-size:11px;padding:12px 2px 3px}.rtc-screen-zone{margin-top:10px}.rtc-screen-zone h4{margin:0 0 8px;font-size:11px;color:#b8b8c2;font-weight:500}.screen-share-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px}.screen-share-grid:empty{display:none}@media(max-width:700px){.rtc-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.rtc-grid.cinema{grid-template-columns:repeat(2,minmax(0,1fr))}.rtc-tile.spotlight{grid-column:1/-1;grid-row:auto}.screen-share-grid{grid-template-columns:1fr}}
`;
css.textContent+=`
.rtc-tile .rtc-relay-frame{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#080809}
.rtc-tile .rtc-relay-frame[hidden]{display:none!important}
.rtc-tile.camera-off video,.rtc-tile.camera-off .rtc-relay-frame{opacity:0}
.rtc-relay-note{font-size:10px;color:#a9a39a;line-height:1.4;margin:8px 0 0}
`;
document.head.appendChild(css);

const anchor=document.querySelector('.room-actions');
const panel=document.createElement('section');panel.className='live-call';panel.innerHTML=`
 <div class="live-call-head"><strong>● Live lounge <span id="rtcCount" style="color:#8d8d99;font-weight:400"></span></strong><div class="call-controls">
 <button id="joinLive">📹 Join camera</button><button id="joinVoice">🎧 Join voice</button><button id="rtcUnlock" hidden>🔊 Enable live audio</button><button id="rtcMic" disabled>🎙 Mic</button><button id="rtcCam" disabled>📷 Camera</button><button id="rtcFlip" disabled>↺ Camera</button><button id="rtcScreen" disabled>🖥 Share screen</button><button id="rtcLeave" class="danger" disabled>Leave call</button>
 </div></div><p class="rtc-relay-note">Camera on shares your video with everyone in this room. Low-resolution camera previews also pass through the room server so everyone can see you.</p><div id="rtcEmpty" class="rtc-empty">Join live to talk, turn on camera, or share your screen while the movie stays synced.</div><div id="rtcGrid" class="rtc-grid"></div><div class="rtc-screen-zone"><h4 id="screenTitle" hidden>Shared screens</h4><div id="screenGrid" class="screen-share-grid"></div></div>`;
anchor?.insertAdjacentElement('afterend',panel);
const $r=id=>document.getElementById(id),grid=$r('rtcGrid'),screenGrid=$r('screenGrid');

async function loadIceConfig(){try{const r=await fetch('/rtc-config',{cache:'no-store'});if(r.ok){const d=await r.json();if(Array.isArray(d.iceServers)&&d.iceServers.length)rtcState.iceServers=d.iceServers}}catch{}}
loadIceConfig();

function updateControls(){
 const ready=!!rtcState.me&&!!rtcState.room&&rtcState.socket?.readyState===1;
 $r('joinLive').disabled=!ready||rtcState.joined;$r('joinVoice').disabled=!ready||rtcState.joined;$r('rtcLeave').disabled=!rtcState.joined;$r('rtcMic').disabled=!rtcState.joined;$r('rtcCam').disabled=!rtcState.joined;$r('rtcScreen').disabled=!rtcState.joined;$r('rtcFlip').disabled=!rtcState.joined||!rtcState.media.camera;
 $r('rtcMic').classList.toggle('active',rtcState.media.mic);$r('rtcCam').classList.toggle('active',rtcState.media.camera);$r('rtcScreen').classList.toggle('active',rtcState.media.screen);
 $r('rtcMic').textContent=rtcState.media.mic?'🎙 Mic on':'🔇 Mic off';$r('rtcCam').textContent=rtcState.media.camera?'📷 Camera on':'📷 Camera off';$r('rtcScreen').textContent=rtcState.media.screen?'🖥 Stop sharing':'🖥 Share screen';
 $r('rtcEmpty').hidden=rtcState.joined||grid.children.length>0;$r('rtcCount').textContent=rtcState.room?`· ${(rtcState.room.members||[]).filter(m=>m.media?.joined).length} live`:'';
 grid.classList.toggle('cinema',!!rtcState.room?.playback?.playing);
}

function ensureTile(id,name,local=false){let tile=grid.querySelector(`[data-peer="${CSS.escape(id)}"]`);if(tile)return tile;tile=document.createElement('article');tile.className='rtc-tile'+(local?' local':'');tile.dataset.peer=id;tile.innerHTML=`<video autoplay playsinline ${local?'muted':''}></video><img class="rtc-relay-frame" alt="" hidden><span class="rtc-label">${esc(name)}${local?' · you':''}</span><div class="rtc-badges"></div><div class="rtc-host-tools"></div>`;grid.appendChild(tile);return tile}
function setConnBadge(id,text=''){const tile=grid.querySelector(`[data-peer="${CSS.escape(id)}"]`);if(tile)tile.dataset.conn=text;updateTileBadges(id)}
function updateTileBadges(id){const tile=grid.querySelector(`[data-peer="${CSS.escape(id)}"]`);if(!tile)return;const m=id===rtcState.me?{media:{...rtcState.media}}:member(id);const media=m?.media||{};tile.classList.toggle('camera-off',media.camera===false);if(media.camera===false)clearRelayImage(tile);tile.classList.toggle('spotlight',rtcState.spotlight===id);const badges=tile.querySelector('.rtc-badges');const conn=tile.classList.contains('camera-relayed')?'server relay':tile.dataset.conn;badges.innerHTML=`${conn&&conn!=='connected'?`<span class="rtc-badge">${esc(conn)}</span>`:''}${media.mic===false?'<span class="rtc-badge">🔇</span>':''}${media.camera===false?'<span class="rtc-badge">📷 off</span>':''}`;const tools=tile.querySelector('.rtc-host-tools');if(isHost()&&id!==rtcState.me){tools.innerHTML=`<button data-host-mute="${id}">Mute</button><button data-host-cam="${id}">Cam off</button><button data-spot="${id}">${rtcState.spotlight===id?'Unspot':'★ Spotlight'}</button>`}else if(isHost()&&id===rtcState.me){tools.innerHTML=`<button data-spot="${id}">${rtcState.spotlight===id?'Unspot':'★ Spotlight'}</button>`}else tools.innerHTML=''}
function playRemoteVideo(v){const p=v.play();if(p?.catch)p.catch(()=>{$r('rtcUnlock').hidden=false})}
function attachStream(id,stream,name,local=false){const tile=ensureTile(id,name,local),v=tile.querySelector('video');if(v.srcObject!==stream)v.srcObject=stream;v.muted=local;if(local)v.play().catch(()=>{});else playRemoteVideo(v);updateTileBadges(id)}
// Send small, bounded JPEG frames only while our camera is actually on.
// The room server authenticates the sender and forwards to other room members.
const relayCanvas=document.createElement('canvas'),relayContext=relayCanvas.getContext('2d',{alpha:false});
const directVideoProgress=new WeakMap();
function clearRelayImage(tile){
 const img=tile.querySelector('.rtc-relay-frame');
 if(img){img.hidden=true;img.removeAttribute('src')}
 tile.classList.remove('camera-relayed');delete tile.dataset.relayAt;
}
function directVideoHealthy(tile,id){
 const v=tile.querySelector('video'),rec=rtcState.inAV.get(id),track=v?.srcObject?.getVideoTracks()[0];
 if(rec?.pc.connectionState!=='connected'||!track||track.muted||track.readyState!=='live'||v.paused||v.readyState<2||!v.videoWidth)return false;
 const frames=v.getVideoPlaybackQuality?.().totalVideoFrames??v.currentTime;
 const previous=directVideoProgress.get(v),stamp=performance.now();
 if(!previous||previous.frames!==frames){directVideoProgress.set(v,{frames,stamp});return true}
 return stamp-previous.stamp<1200;
}
function receiveCameraFrame(id,frame){
 const m=member(id);
 if(!rtcState.relayAvailable||id===rtcState.me||!m?.online||!m.media?.joined||!m.media.camera||typeof frame!=='string'||!frame.startsWith('data:image/jpeg;base64,')||frame.length>28000)return;
 const tile=ensureTile(id,m.name),img=tile.querySelector('.rtc-relay-frame');
 if(directVideoHealthy(tile,id)){if(!img.hidden){clearRelayImage(tile);updateTileBadges(id)}return}
 tile.dataset.relayAt=String(Date.now());
 img.onload=()=>{if(!tile.isConnected||!member(id)?.media?.camera||!img.getAttribute('src'))return;img.hidden=false;if(!tile.classList.contains('camera-relayed')){tile.classList.add('camera-relayed');updateTileBadges(id)}};
 img.src=frame;
}
function sendCameraFrame(){
 if(!rtcState.relayAvailable||!rtcState.joined||!rtcState.media.camera||rtcState.socket?.readyState!==1||rtcState.socket.bufferedAmount>65536)return;
 if(!rtcState.room?.members?.some(m=>m.id!==rtcState.me&&m.online))return;
 const track=rtcState.localStream?.getVideoTracks()[0];
 if(!track?.enabled||track.readyState!=='live')return;
 const v=grid.querySelector('.rtc-tile.local video');
 if(!v||v.readyState<2||!v.videoWidth||!v.videoHeight||!relayContext)return;
 const scale=Math.min(1,320/Math.max(v.videoWidth,v.videoHeight));
 relayCanvas.width=Math.max(1,Math.round(v.videoWidth*scale));relayCanvas.height=Math.max(1,Math.round(v.videoHeight*scale));
 try{
  relayContext.drawImage(v,0,0,relayCanvas.width,relayCanvas.height);
  let frame=relayCanvas.toDataURL('image/jpeg',0.6);
  if(frame.length>28000)frame=relayCanvas.toDataURL('image/jpeg',0.3);
  if(frame.startsWith('data:image/jpeg;base64,')&&frame.length<=28000)rtcState.socket.send(JSON.stringify({type:'rtc-camera-frame',frame}));
 }catch{}
}
setInterval(()=>{
 sendCameraFrame();
 for(const tile of grid.querySelectorAll('.rtc-tile.camera-relayed')){
  if(Date.now()-Number(tile.dataset.relayAt)>2200){clearRelayImage(tile);updateTileBadges(tile.dataset.peer)}
 }
},200);

function removeTile(id){grid.querySelector(`[data-peer="${CSS.escape(id)}"]`)?.remove()}
function attachScreen(id,stream,name,local=false){let tile=screenGrid.querySelector(`[data-screen-peer="${CSS.escape(id)}"]`);if(!tile){tile=document.createElement('article');tile.className='rtc-tile screen-tile'+(local?' local':'');tile.dataset.screenPeer=id;tile.innerHTML=`<video autoplay playsinline ${local?'muted':''}></video><span class="rtc-label">🖥 ${esc(name)}${local?' · you':''}</span>`;screenGrid.appendChild(tile)}const v=tile.querySelector('video');v.srcObject=stream;v.muted=local;if(local)v.play().catch(()=>{});else playRemoteVideo(v);$r('screenTitle').hidden=false}
function removeScreen(id){screenGrid.querySelector(`[data-screen-peer="${CSS.escape(id)}"]`)?.remove();$r('screenTitle').hidden=!screenGrid.children.length}

function iceKey(channel,peer,session){return`${channel}:${peer}:${session}`}
function queueIce(channel,peer,session,candidate){const k=iceKey(channel,peer,session),arr=rtcState.pendingIce.get(k)||[];arr.push(candidate);rtcState.pendingIce.set(k,arr)}
async function flushIce(channel,peer,session,pc){const k=iceKey(channel,peer,session),arr=rtcState.pendingIce.get(k)||[];rtcState.pendingIce.delete(k);for(const c of arr)try{await pc.addIceCandidate(c)}catch{}}
function closeRecord(rec){try{rec?.pc?.close()}catch{}}
function findRecord(channel,peer,session){for(const incoming of [true,false]){const rec=mapFor(channel,incoming).get(peer);if(rec?.session===session)return rec}return null}
function makePC(target,channel,session,outgoing){const pc=new RTCPeerConnection({iceServers:rtcState.iceServers});pc.onicecandidate=e=>{if(e.candidate)sendRTC('rtc-ice',{target,channel,session,candidate:e.candidate})};pc.onconnectionstatechange=()=>{const state=pc.connectionState,key=`${channel}:${target}`;if(channel==='av'&&!outgoing)setConnBadge(target,state==='connected'?'connected':state);if(state==='connected')rtcState.failedConnections.delete(key);if(state==='failed'&&!rtcState.failedConnections.has(key)){rtcState.failedConnections.add(key);rtcToast(channel==='screen'?'Screen sharing could not reach this participant. This network may need TURN.':(rtcState.relayAvailable?'Direct live audio could not connect. Camera uses the room-server fallback.':'Live camera/audio could not connect. Try another network or configure TURN on the server.'))}if(['failed','closed'].includes(state)){if(channel==='av'&&!member(target)?.media?.joined)removeTile(target);if(channel==='screen'&&!member(target)?.media?.screen)removeScreen(target)}};if(!outgoing){pc.ontrack=e=>{const stream=e.streams?.[0]||new MediaStream([e.track]);const m=member(target);if(channel==='screen')attachScreen(target,stream,m?.name||'Guest');else attachStream(target,stream,m?.name||'Guest')}}return pc}

async function createOutgoingAV(target){if(!rtcState.joined||!rtcState.localStream||rtcState.outAV.has(target)||!member(target)?.media?.joined)return;const session=crypto.randomUUID(),pc=makePC(target,'av',session,true),rec={pc,session};for(const track of rtcState.localStream.getTracks())pc.addTrack(track,rtcState.localStream);rtcState.outAV.set(target,rec);const offer=await pc.createOffer();await pc.setLocalDescription(offer);sendRTC('rtc-offer',{target,channel:'av',session,sdp:pc.localDescription})}
async function createOutgoingScreen(target){if(!rtcState.screenStream||rtcState.outScreen.has(target)||!member(target)?.media?.joined)return;const session=crypto.randomUUID(),pc=makePC(target,'screen',session,true),rec={pc,session};for(const track of rtcState.screenStream.getTracks())pc.addTrack(track,rtcState.screenStream);rtcState.outScreen.set(target,rec);const offer=await pc.createOffer();await pc.setLocalDescription(offer);sendRTC('rtc-offer',{target,channel:'screen',session,sdp:pc.localDescription})}
function connectToPeers(){for(const p of livePeers()){createOutgoingAV(p.id).catch(()=>{});if(rtcState.screenStream)createOutgoingScreen(p.id).catch(()=>{})}}

async function onOffer(from,channel,session,sdp){if(!rtcState.joined)return;const map=mapFor(channel,true);closeRecord(map.get(from));const pc=makePC(from,channel,session,false),rec={pc,session};map.set(from,rec);await pc.setRemoteDescription(sdp);await flushIce(channel,from,session,pc);const answer=await pc.createAnswer();await pc.setLocalDescription(answer);sendRTC('rtc-answer',{target:from,channel,session,sdp:pc.localDescription})}
async function onAnswer(from,channel,session,sdp){const rec=mapFor(channel,false).get(from);if(!rec||rec.session!==session)return;await rec.pc.setRemoteDescription(sdp);await flushIce(channel,from,session,rec.pc)}
async function onIce(from,channel,session,candidate){const rec=findRecord(channel,from,session);if(!rec||!rec.pc.remoteDescription)return queueIce(channel,from,session,candidate);try{await rec.pc.addIceCandidate(candidate)}catch{}}

function publishState(){sendRTC('rtc-state',{joined:rtcState.joined,mic:rtcState.media.mic,camera:rtcState.media.camera,screen:rtcState.media.screen})}
const audioConstraints={echoCancellation:true,noiseSuppression:true,autoGainControl:true};
function cameraConstraints(){return{width:{ideal:1280},height:{ideal:720},facingMode:{ideal:rtcState.facing}}}
async function getMedia(withCamera){if(!navigator.mediaDevices?.getUserMedia)throw new Error('Camera/microphone are unavailable in this browser.');if(!withCamera)return navigator.mediaDevices.getUserMedia({audio:audioConstraints,video:false});try{return await navigator.mediaDevices.getUserMedia({audio:audioConstraints,video:cameraConstraints()})}catch(primaryError){for(const fallback of [{audio:false,video:cameraConstraints(),message:'Camera joined. Microphone was unavailable; turn it on from Mic if permission is available.'},{audio:audioConstraints,video:false,message:'Microphone joined. Camera was unavailable; turn it on from Camera if permission is available.'}]){try{const stream=await navigator.mediaDevices.getUserMedia({audio:fallback.audio,video:fallback.video});rtcToast(fallback.message);return stream}catch{}}throw primaryError}}
function mediaErrorMessage(error){if(error?.name==='NotAllowedError'||error?.name==='SecurityError')return'Camera/mic permission is blocked. Check this site’s browser permissions.';if(error?.name==='NotFoundError')return'No camera or microphone was found on this device.';if(error?.name==='NotReadableError')return'Camera/microphone is busy in another app. Close it and try again.';return'Could not start live media. Check device permissions and try again.'}
async function joinMode(withCamera){if(rtcState.joined)return;if(!rtcState.room||!rtcState.me)return rtcToast('Create or join a room first.');try{const stream=await getMedia(withCamera);rtcState.localStream=stream;rtcState.joined=true;rtcState.media={joined:true,mic:!!stream.getAudioTracks().length,camera:!!stream.getVideoTracks().length,screen:false};attachStream(rtcState.me,stream,member(rtcState.me)?.name||'You',true);publishState();connectToPeers();updateControls()}catch(e){rtcToast(mediaErrorMessage(e))}}
function closeMap(map){for(const rec of map.values())closeRecord(rec);map.clear()}
function removeAllRemoteTiles(){grid.querySelectorAll('.rtc-tile').forEach(t=>{if(t.dataset.peer!==rtcState.me)t.remove()});screenGrid.innerHTML='';$r('screenTitle').hidden=true}
function leaveLive(){if(!rtcState.joined)return;stopScreen(false);for(const t of rtcState.localStream?.getTracks()||[])t.stop();rtcState.localStream=null;rtcState.joined=false;rtcState.media={joined:false,mic:false,camera:false,screen:false};for(const map of [rtcState.outAV,rtcState.inAV,rtcState.outScreen,rtcState.inScreen])closeMap(map);rtcState.pendingIce.clear();removeTile(rtcState.me);removeAllRemoteTiles();publishState();if(rtcState.room)handleRoomState(rtcState.room);else updateControls()}
async function toggleMic(){let track=rtcState.localStream?.getAudioTracks()[0];if(!track){try{const stream=await navigator.mediaDevices.getUserMedia({audio:audioConstraints,video:false});track=stream.getAudioTracks()[0];if(!track)return rtcToast('Microphone could not be enabled. Check browser permission.');rtcState.localStream.addTrack(track);rtcState.media.mic=true;attachStream(rtcState.me,rtcState.localStream,member(rtcState.me)?.name||'You',true);publishState();updateControls();updateTileBadges(rtcState.me);await restartOutgoingAV();return}catch(e){return rtcToast(mediaErrorMessage(e))}}track.enabled=!track.enabled;rtcState.media.mic=track.enabled;publishState();updateControls();updateTileBadges(rtcState.me)}
async function restartOutgoingAV(){closeMap(rtcState.outAV);await Promise.all(livePeers().map(p=>createOutgoingAV(p.id).catch(()=>{})))}
async function toggleCam(){let track=rtcState.localStream?.getVideoTracks()[0];if(!track){try{const s=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280},height:{ideal:720},facingMode:{ideal:rtcState.facing}},audio:false});track=s.getVideoTracks()[0];rtcState.localStream.addTrack(track);rtcState.media.camera=true;attachStream(rtcState.me,rtcState.localStream,member(rtcState.me)?.name||'You',true);publishState();updateControls();updateTileBadges(rtcState.me);await restartOutgoingAV();return}catch{return rtcToast('Camera could not be enabled. Check browser permission.')}}track.enabled=!track.enabled;rtcState.media.camera=track.enabled;publishState();updateControls();updateTileBadges(rtcState.me)}
async function flipCamera(){if(!rtcState.joined||!rtcState.media.camera)return;const old=rtcState.localStream?.getVideoTracks()[0];rtcState.facing=rtcState.facing==='user'?'environment':'user';try{const s=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:rtcState.facing},width:{ideal:1280},height:{ideal:720}},audio:false});const next=s.getVideoTracks()[0];for(const rec of rtcState.outAV.values()){const sender=rec.pc.getSenders().find(x=>x.track?.kind==='video');if(sender)await sender.replaceTrack(next)}if(old){rtcState.localStream.removeTrack(old);old.stop()}rtcState.localStream.addTrack(next);attachStream(rtcState.me,rtcState.localStream,member(rtcState.me)?.name||'You',true)}catch{rtcState.facing=rtcState.facing==='user'?'environment':'user';rtcToast('Could not switch camera on this device.')}}
async function startScreen(){if(!rtcState.joined)return;if(rtcState.screenStream)return stopScreen();if(!navigator.mediaDevices?.getDisplayMedia)return rtcToast('Screen sharing is unavailable in this browser.');try{const s=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:{ideal:30,max:30}},audio:true});rtcState.screenStream=s;rtcState.media.screen=true;attachScreen(rtcState.me,s,member(rtcState.me)?.name||'You',true);s.getVideoTracks()[0]?.addEventListener('ended',()=>stopScreen());publishState();for(const p of livePeers())createOutgoingScreen(p.id).catch(()=>{});updateControls()}catch(e){if(e.name!=='NotAllowedError')rtcToast('Screen sharing could not start.')}}
function stopScreen(publish=true){if(!rtcState.screenStream)return;for(const t of rtcState.screenStream.getTracks())t.stop();rtcState.screenStream=null;rtcState.media.screen=false;closeMap(rtcState.outScreen);removeScreen(rtcState.me);if(publish)publishState();updateControls()}

$r('joinLive').onclick=()=>joinMode(true);$r('joinVoice').onclick=()=>joinMode(false);$r('rtcLeave').onclick=leaveLive;$r('rtcMic').onclick=toggleMic;$r('rtcCam').onclick=toggleCam;$r('rtcFlip').onclick=flipCamera;$r('rtcScreen').onclick=startScreen;$r('rtcUnlock').onclick=()=>{for(const v of panel.querySelectorAll('video')){if(!v.muted)v.play().catch(()=>{})}$r('rtcUnlock').hidden=true};
panel.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.hostMute)sendRTC('rtc-command',{target:b.dataset.hostMute,command:'mute'});if(b.dataset.hostCam)sendRTC('rtc-command',{target:b.dataset.hostCam,command:'camera-off'});if(b.dataset.spot)sendRTC('rtc-spotlight',{target:rtcState.spotlight===b.dataset.spot?'':b.dataset.spot})});

function closeIncomingScreen(id){closeRecord(rtcState.inScreen.get(id));rtcState.inScreen.delete(id);removeScreen(id)}
function cleanupPeer(id){for(const map of [rtcState.outAV,rtcState.inAV,rtcState.outScreen,rtcState.inScreen]){closeRecord(map.get(id));map.delete(id)}removeTile(id);removeScreen(id)}
function handleCommand(command){if(!rtcState.joined)return;if(command==='mute'){const t=rtcState.localStream?.getAudioTracks()[0];if(t)t.enabled=false;rtcState.media.mic=false;rtcToast('The room host muted your microphone.')}if(command==='camera-off'){const t=rtcState.localStream?.getVideoTracks()[0];if(t)t.enabled=false;rtcState.media.camera=false;rtcToast('The room host turned your camera off.')}publishState();updateControls();updateTileBadges(rtcState.me)}
function handleRoomState(data){const previous=rtcState.room?.members||[];rtcState.room=data;rtcState.spotlight=data.spotlight||null;const currentIds=new Set((data.members||[]).filter(x=>x.online).map(x=>x.id));for(const p of previous)if(p.id!==rtcState.me&&!currentIds.has(p.id))cleanupPeer(p.id);for(const m of data.members||[]){if(m.id===rtcState.me){updateTileBadges(m.id);continue}if(!m.online||!m.media?.joined||(!rtcState.joined&&!m.media.camera)){cleanupPeer(m.id);continue}ensureTile(m.id,m.name,false);updateTileBadges(m.id);if(!rtcState.joined||!m.media?.screen)closeIncomingScreen(m.id)}if(rtcState.joined)connectToPeers();grid.querySelectorAll('.rtc-tile').forEach(t=>t.classList.toggle('spotlight',t.dataset.peer===rtcState.spotlight));updateControls()}

// rtc.js loads before enhancements-v3.js. Each wrapper adds a listener to the same socket instance.
const BaseWS=window.WebSocket;
window.WebSocket=class FrameRTCWebSocket extends BaseWS{
 constructor(...args){super(...args);rtcState.socket=this;this.addEventListener('message',e=>{let d;try{d=JSON.parse(e.data)}catch{return}if(d.type==='welcome'){rtcState.me=d.id;rtcState.relayAvailable=d.cameraRelay===true;if(rtcState.localStream){attachStream(d.id,rtcState.localStream,member(d.id)?.name||'You',true);publishState()}updateControls()}else if(d.type==='state')handleRoomState(d);else if(d.type==='rtc-offer')onOffer(d.from,d.channel,d.session,d.sdp).catch(()=>{});else if(d.type==='rtc-answer')onAnswer(d.from,d.channel,d.session,d.sdp).catch(()=>{});else if(d.type==='rtc-ice')onIce(d.from,d.channel,d.session,d.candidate).catch(()=>{});else if(d.type==='rtc-command')handleCommand(d.command);else if(d.type==='rtc-camera-frame')receiveCameraFrame(d.from,d.frame)});this.addEventListener('close',()=>{if(rtcState.socket!==this)return;rtcState.relayAvailable=false;rtcState.room=null;for(const map of [rtcState.outAV,rtcState.inAV,rtcState.outScreen,rtcState.inScreen])closeMap(map);rtcState.pendingIce.clear();removeAllRemoteTiles();updateControls()})}
};

window.addEventListener('beforeunload',()=>{try{leaveLive()}catch{}});updateControls();
