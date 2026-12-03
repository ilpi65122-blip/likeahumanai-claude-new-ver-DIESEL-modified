// npm run db:migrate | db:seed | db:reset
import { loadEnvFile, readConfig } from './config.js';
import { dropAll, migrate } from './db.js';
import { openDatabase } from './open.js';
import { isSeeded, seed } from './seed.js';
import { accountsTable } from './accounts.js';

loadEnvFile();
const config = readConfig();
const command = process.argv[2];
const db = await openDatabase(config);
try {
  if (command === 'migrate') {
    const applied = await migrate(db);
    console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.');
  } else if (command === 'seed') {
    await migrate(db);
    if (await isSeeded(db)) console.log('Sample data already present. Use npm run db:reset to start over.');
    else {
      await seed(db, config.seedPassword);
      console.log('Seeded.');
    }
  } else if (command === 'reset') {
    await dropAll(db);
    await migrate(db);
    await seed(db, config.seedPassword);
    console.log(`Demo data reset in ${db.label}.\n\n${accountsTable(config.seedPassword)}`);
  } else {
    console.log('Usage: npm run db:migrate | npm run db:seed | npm run db:reset');
    process.exitCode = 1;
  }
} finally {
  await db.close();
}
