import api from './api';

export const activityService = {
  getActivities: async (params = {}, options = {}) => {
    const response = await api.get('/activity', { params, signal: options.signal });
    return response.data;
  }
};
