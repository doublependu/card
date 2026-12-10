// The solver runs here, off the main thread, so a hint never costs an animation frame
import { serveRobots } from '@card/shared/bots/serve.js';
import { decide } from './hint.js';

serveRobots(decide);
