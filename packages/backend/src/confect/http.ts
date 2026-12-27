import * as ConfectHttpRouter from '@confect/server/HttpRouter';

import { signInSessionRoutes } from './signInSessionRoutes';
import { authKit } from './workosAuth';

const http = ConfectHttpRouter.make(signInSessionRoutes);

authKit.registerRoutes(http);

export default http;
