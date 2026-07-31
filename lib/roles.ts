import { adminRoles, userRoles, viewerRoles } from '@/constants/roles';

export const isAdmin = (user: User) => adminRoles.includes(user.role.toLowerCase());
export const isUser = (user: User) => userRoles.includes(user.role.toLowerCase());
export const isViewer = (user: User) => viewerRoles.includes(user.role.toLowerCase());
