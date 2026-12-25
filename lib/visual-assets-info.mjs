export const ASSET_REVISION='6c571b0825ee27b81f01127c2bd0d4ba2c89abb9';
export const ASSET_VERSIONS=['1.8.8','1.9','1.10','1.11.2','1.12','1.13','1.13.2','1.14.4','1.15.2','1.16.1','1.16.4','1.17.1','1.18.1','1.19.1','1.20.2','1.21.1','1.21.4','1.21.5','1.21.6','1.21.7','1.21.8','1.21.9','1.21.10','1.21.11','26.1'];
const fail=(message,status=404)=>Object.assign(Error(message),{status});
const compare=(a,b)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++){const d=(x[i]||0)-(y[i]||0);if(d)return d;}return 0;};
export function selectAssetVersion(version){if(!/^\d{1,2}\.\d{1,2}(?:\.\d{1,2})?$/.test(version))throw fail('Invalid Minecraft asset version.',400);return ASSET_VERSIONS.filter(v=>compare(v,version)<=0).at(-1)||ASSET_VERSIONS[0];}
