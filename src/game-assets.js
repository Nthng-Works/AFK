import {ASSET_REVISION,selectAssetVersion} from '../lib/visual-assets-info.mjs';
const catalogs=new Map();
export function iconURL(item,version){if(!item?.name||!/^[a-z0-9_]+$/.test(item.name))return '';let selected;try{selected=selectAssetVersion(version);}catch{return '';}return '/api/minecraft-assets/'+ASSET_REVISION+'/'+selected+'/icon/'+item.name+'/'+Math.max(0,Math.min(32767,Number(item.metadata)||0))+'.png';}
export function textureURL(version,path){return '/api/minecraft-assets/'+ASSET_REVISION+'/'+version+'/texture/'+path+'.png';}
export function getAssetCatalog(version){if(!catalogs.has(version)){const p=window.afk.api('/minecraft-assets/catalog?version='+encodeURIComponent(version));catalogs.set(version,p);p.catch(()=>catalogs.delete(version));}return catalogs.get(version);}
