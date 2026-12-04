import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';
import { databaseConfig } from '../config/database.ts';

dotenv.config();

const { sqlHost, sqlPort, sqlDbName, sqlAdminUser, sqlAdminPassword, databaseUrl, ssl } =
  databaseConfig.postgres;

if (!databaseUrl && (!sqlHost || !sqlDbName || !sqlAdminUser || !sqlAdminPassword)) {
  throw new Error(
    'Set DATABASE_URL or SQL_HOST, SQL_DB_NAME, SQL_ADMIN_USER, and SQL_ADMIN_PASSWORD in environment variables.'
  );
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: databaseUrl
    ? {
        url: databaseUrl,
        ssl,
      }
    : {
        host: sqlHost,
        port: sqlPort,
        user: sqlAdminUser,
        password: sqlAdminPassword,
        database: sqlDbName,
        ssl,
      },
  verbose: true,
});
