const DEFAULT_EXPENSE_CATEGORIES = [
  { name: 'Food & Dining', icon: 'utensils' },
  { name: 'Shopping', icon: 'shopping-bag' },
  { name: 'Transportation', icon: 'car' },
  { name: 'Entertainment', icon: 'film' },
  { name: 'Bills & Utilities', icon: 'zap' },
  { name: 'Healthcare', icon: 'heart-pulse' },
  { name: 'Education', icon: 'graduation-cap' },
  { name: 'Travel', icon: 'plane' },
  { name: 'Housing', icon: 'home' },
  { name: 'Other', icon: 'tag' }
];

const DEFAULT_INCOME_CATEGORIES = [
  { name: 'Salary', icon: 'briefcase' },
  { name: 'Freelance', icon: 'laptop' },
  { name: 'Business', icon: 'building-2' },
  { name: 'Investments', icon: 'trending-up' },
  { name: 'Gifts', icon: 'gift' },
  { name: 'Other', icon: 'coins' }
];

/**
 * Seed default income and expense categories for a newly registered user.
 */
function seedDefaultCategories(db, userId) {
  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO categories (user_id, name, type, icon)
    VALUES (?, ?, ?, ?)
  `);

  const run = db.transaction((uid) => {
    for (const cat of DEFAULT_EXPENSE_CATEGORIES) {
      insertStmt.run(uid, cat.name, 'expense', cat.icon);
    }
    for (const cat of DEFAULT_INCOME_CATEGORIES) {
      insertStmt.run(uid, cat.name, 'income', cat.icon);
    }
  });

  run(userId);
}

module.exports = {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  seedDefaultCategories
};
