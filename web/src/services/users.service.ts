import { api } from './api';

export const usersService = {
  me: () => api<{ id: string; address: string; displayName: string | null }>('/users/me'),
};
