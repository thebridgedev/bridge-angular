// Writes src/environments/environment.ts from BRIDGE_ISSUER: the browser's one setting, the issuer (never a secret).
import { writeFileSync } from 'node:fs';

const issuer = process.env.BRIDGE_ISSUER;
if (!issuer) {
	console.error('BRIDGE_ISSUER is not set: the issuer from your app\'s settings in Bridge.');
	process.exit(1);
}
writeFileSync(new URL('../src/environments/environment.ts', import.meta.url), `export const environment = { bridgeIssuer: ${JSON.stringify(issuer)} };\n`);
