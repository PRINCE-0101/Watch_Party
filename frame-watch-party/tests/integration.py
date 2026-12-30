"""Real WebSocket integration + loopback benchmark. No browser simulation claims."""
import asyncio,base64,json,os,statistics,sys,time,platform
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from aiohttp import web,ClientSession
from server_v5 import make_app,rooms,now

async def until(ws, predicate, timeout=4):
    async def read():
        while True:
            data=await ws.receive_json()
            if predicate(data): return data
    return await asyncio.wait_for(read(),timeout)

async def main():
    runner=web.AppRunner(make_app());await runner.setup();site=web.TCPSite(runner,'127.0.0.1',0);await site.start()
    port=site._server.sockets[0].getsockname()[1]
    checks=[];latencies=[]
    async with ClientSession() as session:
        health=await session.get(f'http://127.0.0.1:{port}/health')
        assert health.status==200 and (await health.json())['liveLounge'] is True
        rtc_config=await session.get(f'http://127.0.0.1:{port}/rtc-config')
        assert rtc_config.status==200 and (await rtc_config.json())['iceServers']
        checks.append('Production v5 health and ICE config endpoints respond')
        turn_keys=('TURN_URL','TURN_USERNAME','TURN_CREDENTIAL')
        previous_turn={key:os.environ.get(key) for key in turn_keys}
        try:
            os.environ['TURN_URL']='turn:relay.example:80,turns:relay.example:443?transport=tcp'
            os.environ['TURN_USERNAME']='test-user'
            os.environ['TURN_CREDENTIAL']='test-credential'
            configured=await session.get(f'http://127.0.0.1:{port}/rtc-config')
            ice_servers=(await configured.json())['iceServers']
            assert ice_servers[-1]['urls']==['turn:relay.example:80','turns:relay.example:443?transport=tcp']
            assert ice_servers[-1]['username']=='test-user' and ice_servers[-1]['credential']=='test-credential'
        finally:
            for key,value in previous_turn.items():
                if value is None: os.environ.pop(key,None)
                else: os.environ[key]=value
        checks.append('Multiple TURN transports and credentials appear in ICE config')
        async def join(code=None,token=None):
            ws=await session.ws_connect(f'http://127.0.0.1:{port}/ws')
            await ws.send_json({'type':'join' if code else 'create','code':code,'token':token,'name':'Test viewer'})
            welcome=await until(ws,lambda d:d['type']=='welcome')
            await until(ws,lambda d:d['type']=='state')
            return ws,welcome
        host,welcome=await join();code=welcome['code'];clients=[host];identities=[welcome]
        for _ in range(9):
            ws,w=await join(code);clients.append(ws);identities.append(w)
        checks.append('10 concurrent WebSocket clients joined one room')
        await host.send_json({
            'type':'rtc-offer','target':identities[1]['id'],'channel':'av',
            'session':'av-session','sdp':{'type':'offer','sdp':'v=0\\r\\n'},
        })
        offered=await until(clients[1],lambda d:d.get('type')=='rtc-offer' and d.get('session')=='av-session')
        assert offered['from']==welcome['id'] and offered['channel']=='av'
        await clients[1].send_json({
            'type':'rtc-answer','target':welcome['id'],'channel':'av',
            'session':'av-session','sdp':{'type':'answer','sdp':'v=0\\r\\n'},
        })
        answered=await until(host,lambda d:d.get('type')=='rtc-answer' and d.get('session')=='av-session')
        assert answered['from']==identities[1]['id'] and answered['channel']=='av'
        await host.send_json({
            'type':'rtc-ice','target':identities[1]['id'],'channel':'screen',
            'session':'screen-session','candidate':{'candidate':'candidate:1'},
        })
        candidate=await until(clients[1],lambda d:d.get('type')=='rtc-ice' and d.get('session')=='screen-session')
        assert candidate['from']==welcome['id'] and candidate['channel']=='screen'
        checks.append('Camera/audio offers, answers and screen-share ICE relay to the intended peer')
        # Camera relay is independent of ICE and works for passive room viewers.
        assert welcome['cameraRelay'] is True
        guest=clients[1]
        outsider,_=await join()
        def frame(label):
            return 'data:image/jpeg;base64,'+base64.b64encode(b'\xff\xd8'+label+b'\xff\xd9').decode()
        async def assert_not_received(ws, payload):
            try:
                await until(ws,lambda d:d.get('type')=='rtc-camera-frame' and d.get('frame')==payload,timeout=.30)
            except asyncio.TimeoutError:
                return
            raise AssertionError('Unexpected camera frame')
        first=frame(b'host camera')
        await host.send_json({'type':'rtc-state','joined':True,'camera':True})
        await until(host,lambda d:d.get('type')=='state' and d['members'][0]['media']['camera'])
        await host.send_json({'type':'rtc-camera-frame','frame':first,'from':'spoofed'})
        got=await until(guest,lambda d:d.get('type')=='rtc-camera-frame')
        assert got['from']==welcome['id'] and got['frame']==first
        assert (await until(clients[2],lambda d:d.get('type')=='rtc-camera-frame'))['frame']==first
        await assert_not_received(outsider,first)
        await assert_not_received(host,first)
        second=frame(b'guest camera')
        await guest.send_json({'type':'rtc-state','joined':True,'camera':True})
        await until(guest,lambda d:d.get('type')=='state' and any(m['id']==identities[1]['id'] and m['media']['camera'] for m in d['members']))
        await guest.send_json({'type':'rtc-camera-frame','frame':second})
        got=await until(host,lambda d:d.get('type')=='rtc-camera-frame')
        assert got['from']==identities[1]['id'] and got['frame']==second
        await guest.send_json({'type':'rtc-state','joined':True,'camera':False})
        await until(host,lambda d:d.get('type')=='state' and not next(m for m in d['members'] if m['id']==identities[1]['id'])['media']['camera'])
        blocked=frame(b'camera off')
        await guest.send_json({'type':'rtc-camera-frame','frame':blocked})
        await assert_not_received(host,blocked)
        await outsider.close()
        checks.append('Camera relay reaches host, members and passive viewers; no cross-room, self or camera-off forwarding')
        await host.send_json({'type':'load','url':'https://example.org/test.mp4','title':'Test'})
        await until(host,lambda d:d['type']=='state' and d['playback']['url'])
        await clients[1].send_json({'type':'play'})
        await until(clients[1],lambda d:d['type']=='error' and 'host' in d['message'])
        checks.append('Non-host playback rejected')
        for i in range(60):
            started=time.perf_counter()
            await host.send_json({'type':'seek','position':i+100})
            await asyncio.gather(*(until(c,lambda d,i=i:d['type']=='state' and d['playback']['position']==i+100) for c in clients))
            latencies.append((time.perf_counter()-started)*1000)
            await asyncio.sleep(.04)
        checks.append('60 seek controls reached all 10 clients')
        await host.send_json({'type':'play'})
        await until(host,lambda d:d['type']=='state' and d['playback']['playing'])
        await asyncio.sleep(.15)
        late,lateid=await join(code);await late.send_json({'type':'sync'})
        state=await until(late,lambda d:d['type']=='state')
        assert state['playback']['position']>159
        checks.append('Late join receives advanced authoritative timeline')
        await clients[2].close();resumed,resumeid=await join(code,identities[2]['token']);clients[2]=resumed
        assert resumeid['id']==identities[2]['id'];checks.append('Reconnect token restores member identity')
        await host.send_json({'type':'add','url':'https://example.org/a.mp4','title':'A','actionId':'one'})
        await host.send_json({'type':'add','url':'https://example.org/a.mp4','title':'A','actionId':'one'})
        await host.send_json({'type':'sync'})
        state=await until(host,lambda d:d['type']=='state' and len(d['playlist'])==1)
        await asyncio.sleep(.05)
        assert len(rooms[code]['playlist'])==1;checks.append('Duplicate action ID does not duplicate playlist entry')
        await asyncio.gather(*(c.send_json({'type':'chat','text':f'message {i}'}) for i,c in enumerate(clients)))
        await until(host,lambda d:d['type']=='state' and len(d['messages'])==10)
        checks.append('Concurrent chat actions preserved')
        await host.send_json({'type':'poll','question':'Next?','options':['A','B']})
        await until(host,lambda d:d['type']=='state' and d['poll'] is not None)
        await clients[1].send_json({'type':'vote','choice':0});await clients[1].send_json({'type':'vote','choice':1})
        state=await until(host,lambda d:d['type']=='state' and d['poll'] and d['poll']['votes'].get(identities[1]['id'])==1)
        assert len(state['poll']['votes'])==1;checks.append('Changing a vote replaces the prior vote')
        await host.send_json({'type':'transfer','id':identities[1]['id']})
        await until(host,lambda d:d['type']=='state' and d['host']==identities[1]['id'])
        checks.append('Explicit host transfer succeeds')
        await clients[1].close()
        rooms[code]['members'][identities[1]['id']]['left']=now()-16000
        await until(host,lambda d:d['type']=='state' and d['host']==welcome['id'])
        checks.append('Disconnected host replaced after grace period (clock advanced in test)')
        await host.send_str('{bad json')
        await until(host,lambda d:d['type']=='error')
        await host.send_json({'type':'ping','time':123})
        await until(host,lambda d:d['type']=='pong' and d['echo']==123)
        checks.append('Malformed input rejected without losing the socket')
        for c in clients+[late]: await c.close()
    await runner.cleanup()
    ordered=sorted(latencies);p95=ordered[int(len(ordered)*.95)-1]
    result={'environment':f'{platform.system()} / Python {platform.python_version()} / aiohttp / TCP loopback','clients':10,'samples':len(latencies),'metric':'host send to receipt by every one of 10 clients; same-process local TCP','median_ms':round(statistics.median(latencies),2),'p95_ms':round(p95,2),'max_ms':round(max(latencies),2),'checks':checks,'limitations':['Not a LAN or internet measurement','No browser decode/render included','Actual media drift requires multi-browser measurement','Server data is in memory and resets on restart']}
    print(json.dumps(result,indent=2));(Path(__file__).resolve().parents[1]/'docs/benchmark.json').write_text(json.dumps(result,indent=2)+'\n')
if __name__=='__main__':asyncio.run(main())
