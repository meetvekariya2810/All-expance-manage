/**
 * Shared MongoDB filter helper so adding $or search conditions
 * never overwrites existing ownership, date, status, type, or amount filters.
 */
const mergeSearchConditions = (filter, searchConditions) => {
  if (!Array.isArray(searchConditions) || searchConditions.length === 0) {
    return filter;
  }

  if (filter.$or) {
    const remainingConditions = Object.keys(filter)
      .filter((key) => key !== '$or')
      .map((key) => ({ [key]: filter[key] }));

    return {
      $and: [
        { $or: filter.$or },
        { $or: searchConditions },
        ...remainingConditions
      ]
    };
  }

  return {
    ...filter,
    $or: searchConditions
  };
};

/**
 * Shared category name validation (rejects empty or punctuation-only names like ",mm").
 */
const validateCategoryName = (rawName) => {
  if (!rawName || typeof rawName !== 'string') {
    return { valid: false, message: 'Category name is required.' };
  }
  const trimmed = rawName.trim();
  if (trimmed.length < 2 || trimmed.length > 50) {
    return { valid: false, message: 'Category name must be between 2 and 50 characters.' };
  }
  if (!/^[a-zA-Z0-9]/.test(trimmed) || !/[a-zA-Z0-9]/.test(trimmed)) {
    return {
      valid: false,
      message: 'Category name must start with a letter or number and contain alphanumeric characters.'
    };
  }
  if (!/^[a-zA-Z0-9\s&/()._-]+$/.test(trimmed)) {
    return {
      valid: false,
      message: 'Category name contains unsupported special characters.'
    };
  }
  return { valid: true, value: trimmed };
};

/**
 * Resolve an admin member scope filter (`person`) strictly by account ownership
 * so selecting a user (e.g. Meet or Bhavik) never pulls another member's records
 * whose counterparty `person_name` happens to mention their name.
 */
const buildMemberOwnershipFilter = async (UserModel, person) => {
  if (!person || person === 'all') {
    return { targetUser: null, filter: {} };
  }

  const targetUser = await UserModel.findOne({
    $or: [{ _id: person }, { id: person }, { username: person }]
  }).select('_id id username name').lean();

  if (targetUser) {
    return {
      targetUser,
      filter: {
        $or: [{ user_id: targetUser._id }, { user_id: targetUser.username }]
      }
    };
  }

  const escapedPerson = String(person).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return {
    targetUser: null,
    filter: {
      $or: [
        { user_id: person },
        { person_name: { $regex: escapedPerson, $options: 'i' } }
      ]
    }
  };
};

module.exports = {
  mergeSearchConditions,
  validateCategoryName,
  buildMemberOwnershipFilter
};
