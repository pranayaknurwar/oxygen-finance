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

async function seedDefaultCategories(db, userId) {
  const sql = `
    INSERT OR IGNORE INTO categories (user_id, name, type, icon)
    VALUES (?, ?, ?, ?)
  `;
  const statements = [];

  for (const cat of DEFAULT_EXPENSE_CATEGORIES) {
    statements.push({ sql, args: [userId, cat.name, 'expense', cat.icon] });
  }
  for (const cat of DEFAULT_INCOME_CATEGORIES) {
    statements.push({ sql, args: [userId, cat.name, 'income', cat.icon] });
  }

  await db.batch(statements, 'write');
}

module.exports = {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  seedDefaultCategories
};
