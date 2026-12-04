import { passwordHash } from '../src/auth.mjs';
if(!process.stdin.isTTY){console.error('Run in an interactive terminal.');process.exit(1);}
process.stdout.write('Password (hidden): ');
process.stdin.setRawMode(true);process.stdin.setEncoding('utf8');let value='';
process.stdin.on('data',chunk=>{
 for(const c of chunk){if(c==='\u0003'){process.stdin.setRawMode(false);process.exit(1);}if(c==='\r'||c==='\n'){process.stdin.setRawMode(false);process.stdin.pause();process.stdout.write('\n');try{console.log(passwordHash(value));}catch(e){console.error(e.message);process.exitCode=1;}value='';return;}if(c==='\u007f')value=value.slice(0,-1);else if(c>=' '&&value.length<256)value+=c;}
});
