import net from 'node:net';
// setSocket registers its own socket connect listener. Emitting connect here as
// well sends duplicate handshakes/login packets to strict Minecraft proxies.
export function connectPinned(client,target,{onConnect,timeout=30000}={}){
 const socket=net.createConnection({host:target.address,port:target.port,family:target.family});
 socket.setTimeout(timeout,()=>socket.destroy(Error('Connection timed out')));
 socket.once('connect',()=>{socket.setTimeout(0);onConnect?.();});
 client.setSocket(socket);
 return socket;
}
