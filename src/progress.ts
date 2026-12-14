import { startAuthenticatedScreen } from './lib/shell';
import { mountSignIn } from './screens/signin';
import { renderHome } from './screens/home';
import { renderWorkspace } from './screens/workspace';
import { renderBrainstorm } from './screens/brainstorm';
import { renderConfetti } from './screens/confetti';
import { renderJunctions } from './screens/junctions';
import { renderSprint } from './screens/sprint';
import { renderShip } from './screens/ship';
import { renderLantern } from './screens/lantern';
import { renderHarbor } from './screens/harbor';
import { renderTeams } from './screens/teams';
import { renderSettings } from './screens/settings';
import type * as T from './types/progress';

const screen = (document.body.dataset.screen || 'signin') as T.ScreenId;

switch (screen) {
  case 'signin':
    mountSignIn();
    break;
  case 'home':
    startAuthenticatedScreen('home', renderHome);
    break;
  case 'workspace':
    startAuthenticatedScreen('workspace', renderWorkspace);
    break;
  case 'brainstorm':
    startAuthenticatedScreen('brainstorm', renderBrainstorm);
    break;
  case 'confetti':
    startAuthenticatedScreen('confetti', renderConfetti);
    break;
  case 'junctions':
    startAuthenticatedScreen('junctions', renderJunctions);
    break;
  case 'sprint':
    startAuthenticatedScreen('sprint', renderSprint);
    break;
  case 'ship':
    startAuthenticatedScreen('ship', renderShip);
    break;
  case 'lantern':
    startAuthenticatedScreen('lantern', renderLantern);
    break;
  case 'harbor':
    startAuthenticatedScreen('harbor', renderHarbor);
    break;
  case 'teams':
    startAuthenticatedScreen('teams', renderTeams);
    break;
  case 'settings':
    startAuthenticatedScreen('settings', renderSettings);
    break;
  default:
    mountSignIn();
    break;
}
