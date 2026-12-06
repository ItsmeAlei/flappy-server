const fs=require('fs'),c=require('crypto');const h=fs.readFileSync(process.argv[2],'utf8');const dj=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));const pt=fs.readFileSync(process.argv[4]);
const S=Buffer.from(h.match(/S="([^"]+)"/)[1],'base64'),N=+h.match(/N=(\d+)/)[1];const bits=c.pbkdf2Sync(process.env.PW,S,N,64,'sha256');
if(c.createHash('sha256').update(bits.subarray(32)).digest('hex')!==dj.vh)throw 'mismatch';
const iv=c.randomBytes(12);const e=c.createCipheriv('aes-256-gcm',bits.subarray(0,32),iv);const C=Buffer.concat([e.update(pt),e.final(),e.getAuthTag()]);
process.stdout.write(JSON.stringify({iv:iv.toString('base64'),ct:C.toString('base64'),vh:dj.vh}));
