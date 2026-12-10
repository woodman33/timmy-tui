// R12: the pages of the rail beyond Chat, Models & accounts and Canvas (./chat.jsx, ./models.jsx, ./canvas.jsx: imported by
// ../app.jsx). Each page owns its own file here (UI-OWNERSHIP.md).
import { createElement } from 'react';
import { pending } from './pending.jsx';
import ToolsPage from './tools.jsx';
import OpenHandsPage from './openhands.jsx';
import HelpPage from './help.jsx';
import SettingsPage from './settings.jsx';
import VoxVisionPage from './voxvision.jsx';
import MotionPage from './motion.jsx';
import RunsPage from './runs.jsx';
import ControlPage from './control.jsx';
import FilesPage from './files.jsx';
import WorkflowsPage from './workflows.jsx';
import MasterPage from './master.jsx';
import LogsPage from './logs.jsx';
import { AnimatePage, CardLabPage, FilmRoomPage, ModelStudioPage, StreamStudioPage } from './miniapp.jsx';

export const PAGE_PARTS = {
  master: MasterPage,
  logs: LogsPage,
  'card-lab': CardLabPage,
  'film-room': FilmRoomPage,
  'model-studio': ModelStudioPage,
  'stream-studio': StreamStudioPage,
  animate: AnimatePage,
  files: FilesPage,
  workflows: WorkflowsPage,
  runs: RunsPage,
  voxvision: VoxVisionPage,
  motion: MotionPage,
  tools: ToolsPage,
  'mcp-cli': () => createElement(ToolsPage, { view: 'mcp' }),
  'timmy-mcp': () => createElement(ToolsPage, { view: 'timmy' }),
  openhands: OpenHandsPage,
  control: ControlPage,
  help: HelpPage,
  settings: SettingsPage,
};
