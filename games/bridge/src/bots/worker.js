// The robots' thinking runs here, off the main thread, so a robot never costs an animation frame (and the double-dummy solver can
// work out the result card's par while the deal is played)
import { serveRobots } from '@card/shared/bots/serve.js';
import { decide } from './decide.js';

serveRobots(decide);
