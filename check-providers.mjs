import {detect} from './providers.mjs';

const connections=await detect();
console.table(connections.map(({name,status,authentication,mode})=>({name,status,authentication,mode})));
for(const {name,setup,detected} of connections){
  if(!setup)continue;
  console.log('\n'+name+':');
  if(!detected)console.log('Install: '+setup.install);
  console.log('Verify: '+setup.verify+'\nSign-in: '+setup.signIn+'\nGuide: '+setup.docs);
}
console.log('\nNo cloud CLI was launched. CLI detection does not verify sign-in or billing.');
