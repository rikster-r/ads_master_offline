export const adminRoles = ['администратор', 'помощник руководителя', 'мастер'];

export const viewerRoles = ['диспетчер', 'старший диспетчер'];

export const userRoles = ['служебный транспорт', 'исполнитель'];

export const routes = {
  login: {
    fs: '/(auth)/login',
    public: '/login',
  },
  initial: {
    fs: '/(tabs)/houses',
    public: '/houses',
  },
} as const;
