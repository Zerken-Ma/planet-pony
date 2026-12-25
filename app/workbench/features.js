import {send} from './transport.js';
// Bridge for the remaining classic scripts. Module state stays private.
import * as history from './history.js';
import * as rankings from './rankings.js';
import * as trends from './trends.js';
import * as guide from './guide.js';
import './splitter.js';
import './wardrobe.js';
import * as systemdesk from './systemdesk.js';
import * as radar from './radar.js';
import * as creative_api from './creative-api.js';
import * as canvas from './canvas.js';
import * as motion from './motion.js';
import * as creative from './creative.js';

Object.assign(window, {send},
  history,
  rankings,
  trends,
  guide,
  systemdesk,
  radar,
  creative_api,
  canvas,
  motion,
  creative
);
