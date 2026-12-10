import api from './api';

export const searchService = {
  globalSearch: async (query, options = {}) => {
    if (!query || !query.trim()) {
      return {
        success: true,
        query: '',
        totalMatches: 0,
        results: {
          expenses: [],
          funds: [],
          settlements: [],
          categories: [],
          users: []
        }
      };
    }
    const res = await api.get('/search', {
      params: { q: query.trim() },
      signal: options.signal
    });
    return res.data;
  }
};
