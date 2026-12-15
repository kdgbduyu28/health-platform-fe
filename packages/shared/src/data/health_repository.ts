import { AccountRepository } from './repo_account';

export { DatabaseError, signUpReturnAddress } from './repository_base';

/// Every Supabase call the apps make lives here.
///
/// Nothing in this class decides what a user is ALLOWED to see. Row Level
/// Security in health-platform-be already scopes each query to the signed-in
/// user: their own charts, the clinics they belong to, and nothing of any
/// other tenant. The clinic filters that do appear below only pick ONE clinic
/// out of several a user legitimately belongs to.
export class HealthRepository extends AccountRepository {}
