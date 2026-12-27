import { Link } from './link.js';
const link = new Link((m) => postMessage(m));
onmessage = ({ data }) => {
  if (data.ports) link.ports(...data.ports);
  else if (data.ch) link.attach(data.ch);
  else { if (data.mainOrigin) data.origin = performance.timeOrigin - data.mainOrigin; link.set(data); }
};
