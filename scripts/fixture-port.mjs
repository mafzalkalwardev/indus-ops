import {createServer} from 'node:net';
import {once} from 'node:events';

export async function fixturePort() {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe,'listening');
  const port = String(probe.address().port);
  await new Promise(resolve => probe.close(resolve));
  return port;
}
