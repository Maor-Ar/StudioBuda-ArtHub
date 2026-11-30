import { db, auth } from '../config/firebase.js';
import { USER_TYPES, USER_ROLES } from '../config/constants.js';
import { NotFoundError, ValidationError } from '../utils/errors.js';
import { validateEmail, validatePhone, validateName, normalizePhone } from '../utils/validators.js';
import cacheService from './cacheService.js';

class UserService {
  async createUser(userData) {
    const { firstName, lastName, email, passwordHash, userType, role, firebaseUid } = userData;
    const phone = normalizePhone(userData.phone);

    // Validate inputs
    const isOAuthUser = userType && userType !== USER_TYPES.REGULAR;
    const finalFirstName = (firstName?.trim() || '').trim() || (isOAuthUser ? 'User' : '');
    // For OAuth users, if lastName is empty, use firstName as fallback to ensure it's never empty
    const finalLastName = (lastName?.trim() || '').trim() || (isOAuthUser ? finalFirstName || 'User' : '');
    if (isOAuthUser) {
      // OAuth users: only validate email. Names come from Google, phone is empty.
      validateEmail(email);
    } else {
      // Regular users: validate everything
      validateName(finalFirstName, 'firstName');
      validateName(finalLastName, 'lastName');
      validatePhone(phone);
      validateEmail(email);
    }

    if (!firebaseUid) {
      throw new ValidationError('Firebase UID is required to create user');
    }

    const userDoc = {
      firstName: finalFirstName,
      lastName: finalLastName,
      phone: phone ?? '',
      email,
      passwordHash: passwordHash || null,
      userType: userType || USER_TYPES.REGULAR,
      role: role || USER_ROLES.USER,
      hasPurchasedTrial: false, // Default to false
      createdAt: new Date(),
      updatedAt: new Date(),
      isActive: true,
    };

    // Use Firebase UID as the document ID so it matches the auth token
    const docRef = db.collection('users').doc(firebaseUid);
    await docRef.set(userDoc);
    
    // Invalidate cache
    await cacheService.delPattern('user:*');

    return { id: firebaseUid, ...userDoc };
  }

  async getUserById(userId) {
    const cacheKey = cacheService.getUserKey(userId);
    const cached = await cacheService.get(cacheKey);
    if (cached) {
      return cached;
    }

    const doc = await db.collection('users').doc(userId).get();
    if (!doc.exists) {
      throw new NotFoundError('User not found');
    }

    const userData = { id: doc.id, ...doc.data() };
    const { CACHE_TTL } = await import('../config/constants.js');
    await cacheService.set(cacheKey, userData, CACHE_TTL.USER);

    return userData;
  }

  async getUserByEmail(email) {
    validateEmail(email);
    
    const snapshot = await db.collection('users')
      .where('email', '==', email)
      .limit(1)
      .get();

    if (snapshot.empty) {
      return null;
    }

    const doc = snapshot.docs[0];
    return { id: doc.id, ...doc.data() };
  }

  async getUsersByIds(userIds) {
    const map = new Map();
    if (!userIds?.length) {
      return map;
    }

    const uniqueIds = [...new Set(userIds.filter(Boolean))];
    await Promise.all(
      uniqueIds.map(async (userId) => {
        try {
          const user = await this.getUserById(userId);
          map.set(userId, user);
        } catch {
          // Skip missing users
        }
      })
    );

    return map;
  }

  async updateUser(userId, data) {
    const updateData = {
      ...data,
      updatedAt: new Date(),
    };

    await db.collection('users').doc(userId).update(updateData);
    
    // Invalidate user cache
    await cacheService.invalidateUserCache(userId);

    return this.getUserById(userId);
  }

  async checkTrialPurchaseStatus(userId) {
    const user = await this.getUserById(userId);
    return user.hasPurchasedTrial || false;
  }

  async updateAuthEmail(firebaseUid, email) {
    validateEmail(email);
    await auth.updateUser(firebaseUid, { email });
  }
}

export default new UserService();

