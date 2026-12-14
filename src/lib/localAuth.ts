export type Unsubscribe = () => void;
export interface User {uid:string; displayName:string; email:string; getIdToken:()=>Promise<string>}
export const auth:{currentUser:User|null} = {currentUser:null};
const listeners = new Set<(user:User|null)=>unknown>();
export async function request(action:string, args:unknown[]=[]):Promise<any> {
  const response = await fetch('/api/local', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,args})});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Unable to save changes.');
  return data;
}
function setUser(value:any) {
  auth.currentUser = value ? {...value,getIdToken:async()=> 'local-session'} : null;
  for(const listener of listeners) void listener(auth.currentUser);
}
let ready:Promise<void>;
export function onAuthStateChanged(_auth:typeof auth,callback:(user:User|null)=>unknown):Unsubscribe {
  listeners.add(callback);
  if(!ready) ready = request('currentUser').then(setUser).catch(()=>setUser(null));
  else void ready.then(()=>callback(auth.currentUser));
  return ()=>listeners.delete(callback);
}
export async function signInLocal(email:string,password:string,create=false) {
  const user = await request(create?'signup':'signin',[email,password]);
  setUser(user);
}
export async function signOut(_auth:typeof auth) {await request('signout');setUser(null);}
