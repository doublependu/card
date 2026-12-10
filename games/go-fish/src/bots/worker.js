// The robots' thinking runs here, off the main thread, so a robot never costs an animation frame
import { serveRobots } from '@card/shared/bots/serve.js';
import { decide } from './decide.js';

serveRobots(decide);
