import {build} from 'vite';
import {createReadStream,cpSync,mkdirSync,statSync} from 'node:fs';
import {open,rename,unlink} from 'node:fs/promises';

// Keep large binary data out of Rollup's module graph and esbuild's parser.
// Only the portable build needs to inline these files. The dev server keeps
// its normal URL handling, and viteSingleFile still takes care of art and CSS.
const assets=new Map();
const lateMedia={
  name:'aftertide-portable-media',
  enforce:'pre',
  load(id){
    const path=id.split('?')[0];
    if(!/\.(mp3|glb)$/.test(path))return null;
    const key='AFTERTIDE_PORTABLE_'+assets.size+'_MEDIA';
    assets.set(key,path);
    return 'export default '+JSON.stringify(key);
  }
};

const bundle=await build({
  build:{write:false,reportCompressedSize:false},
  plugins:[lateMedia]
});
const files=(Array.isArray(bundle)?bundle[0]:bundle).output;
if(files.length!==1||files[0].fileName!=='index.html')throw Error('Expected one portable HTML file');
const html=files[0].source;
const seen=new Set();
mkdirSync('dist',{recursive:true});
cpSync('public','dist',{recursive:true});
const temp='dist/.aftertide-'+process.pid+'.html';
const output=await open(temp,'wx');

async function embed(path){
  const mime=path.endsWith('.glb')?'model/gltf-binary':'audio/mpeg';
  await output.writeFile('data:'+mime+';base64,');
  let remainder=Buffer.alloc(0);
  for await(const chunk of createReadStream(path,{highWaterMark:192*1024})){
    const bytes=remainder.length?Buffer.concat([remainder,chunk]):chunk;
    // Pad only the final group even if a short read splits a triplet.
    const n=bytes.length-bytes.length%3;
    await output.writeFile(bytes.toString('base64',0,n));
    remainder=bytes.subarray(n);
  }
  if(remainder.length)await output.writeFile(remainder.toString('base64'));
}

try{
  try{
    let cursor=0;
    for(const match of html.matchAll(/AFTERTIDE_PORTABLE_\d+_MEDIA/g)){
      const key=match[0];
      await output.writeFile(html.slice(cursor,match.index));
      await embed(assets.get(key));
      seen.add(key);
      cursor=match.index+key.length;
    }
    await output.writeFile(html.slice(cursor));
    if(!assets.size||assets.size!==seen.size)throw Error('Missing media in the portable release');
  }finally{
    await output.close();
  }
  await rename(temp,'dist/index.html');
}catch(error){
  await unlink(temp).catch(()=>{});
  throw error;
}
console.log('Portable HTML',statSync('dist/index.html').size,'bytes with',seen.size,'embedded media files');
await import('./sounds.mjs');
