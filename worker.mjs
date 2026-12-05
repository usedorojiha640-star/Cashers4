import { api } from './server/api.mjs';

export default {
  fetch(request, env) {
    return new URL(request.url).pathname.startsWith('/api/')
      ? api(request, env) : env.ASSETS.fetch(request);
  },
};
