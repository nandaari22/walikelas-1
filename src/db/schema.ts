import { relations } from 'drizzle-orm';
import { integer, jsonb, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  role: text('role').notNull().default('siswa'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const classSettings = pgTable('class_settings', {
  id: integer('id').primaryKey(),
  className: text('class_name').notNull(),
  schoolName: text('school_name').notNull(),
  academicYear: text('academic_year').notNull(),
  homeroomTeacher: text('homeroom_teacher').notNull(),
  homeroomAvatarUrl: text('homeroom_avatar_url'),
  treasurerName: text('treasurer_name').notNull(),
  monthlyDueAmount: integer('monthly_due_amount').notNull(),
  dueDayOfMonth: integer('due_day_of_month').notNull(),
  reminderTemplate: text('reminder_template').notNull(),
  adminPasswordHash: text('admin_password_hash'),
  schoolLogoUrl: text('school_logo_url'),
  websiteIconUrl: text('website_icon_url'),
});

export const students = pgTable('students', {
  id: text('id').primaryKey(),
  absenNo: integer('absen_no').notNull(),
  nis: text('nis').notNull(),
  name: text('name').notNull(),
  gender: text('gender').notNull(),
  phone: text('phone').notNull().default(''),
  parentPhone: text('parent_phone').notNull().default(''),
  role: text('role'),
  avatarUrl: text('avatar_url'),
  passwordHash: text('password_hash'),
});

export const memasukan = pgTable('memasukan', {
  id: text('id').primaryKey(),
  date: text('date').notNull(),
  type: text('type').notNull().default('masuk'),
  category: text('category').notNull(),
  description: text('description').notNull(),
  amount: integer('amount').notNull(),
  studentId: text('student_id'),
  dueMonth: text('due_month'),
  dueWeek: integer('due_week'),
  recordedBy: text('recorded_by').notNull(),
  createdAt: text('created_at').notNull(),
});

export const pengeluaran = pgTable('pengeluaran', {
  id: text('id').primaryKey(),
  date: text('date').notNull(),
  type: text('type').notNull().default('keluar'),
  category: text('category').notNull(),
  description: text('description').notNull(),
  amount: integer('amount').notNull(),
  studentId: text('student_id'),
  dueMonth: text('due_month'),
  dueWeek: integer('due_week'),
  recordedBy: text('recorded_by').notNull(),
  createdAt: text('created_at').notNull(),
});

// Legacy alias kept only for migration fallback
export const cashTransactions = pgTable('cash_transactions', {
  id: text('id').primaryKey(),
  date: text('date').notNull(),
  type: text('type').notNull(),
  category: text('category').notNull(),
  description: text('description').notNull(),
  amount: integer('amount').notNull(),
  studentId: text('student_id'),
  dueMonth: text('due_month'),
  dueWeek: integer('due_week'),
  recordedBy: text('recorded_by').notNull(),
  createdAt: text('created_at').notNull(),
});

export const monthlyDues = pgTable('monthly_dues', {
  id: text('id').primaryKey(),
  month: text('month').notNull(),
  studentId: text('student_id')
    .references(() => students.id, { onDelete: 'cascade' })
    .notNull(),
  amount: integer('amount').notNull(),
  status: text('status').notNull(),
  paidWeeks: jsonb('paid_weeks').$type<number[]>().notNull().default([]),
  paidAt: text('paid_at'),
  lastRemindedAt: text('last_reminded_at'),
  reminderCount: integer('reminder_count').notNull().default(0),
  note: text('note'),
});

export const attendanceRecords = pgTable('attendance_records', {
  id: text('id').primaryKey(),
  date: text('date').notNull(),
  studentId: text('student_id')
    .references(() => students.id, { onDelete: 'cascade' })
    .notNull(),
  status: text('status').notNull(),
  reason: text('reason'),
  proofUrl: text('proof_url'),
  proofFileName: text('proof_file_name'),
  proofMimeType: text('proof_mime_type'),
  recordedAt: text('recorded_at').notNull(),
});

export const detailBulan = pgTable('detail_bulan', {
  month: text('month').primaryKey(),
  detailsJson: text('details_json').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const hapusPemasukan = pgTable('hapus_pemasukan', {
  id: text('id').primaryKey(),
  payloadJson: text('payload_json').notNull(),
  deletedAt: text('deleted_at').notNull(),
});

export const hapusPengeluaran = pgTable('hapus_pengeluaran', {
  id: text('id').primaryKey(),
  payloadJson: text('payload_json').notNull(),
  deletedAt: text('deleted_at').notNull(),
});

export const hapusSiswa = pgTable('hapus_siswa', {
  id: text('id').primaryKey(),
  payloadJson: text('payload_json').notNull(),
  deletedAt: text('deleted_at').notNull(),
});

export const hapusUser = pgTable('hapus_user', {
  id: text('id').primaryKey(),
  payloadJson: text('payload_json').notNull(),
  deletedAt: text('deleted_at').notNull(),
});

export const authSessions = pgTable('auth_sessions', {
  id: serial('id').primaryKey(),
  action: text('action').notNull(),
  userJson: text('user_json').notNull(),
  loggedAt: text('logged_at').notNull(),
});

export const studentsRelations = relations(students, ({ many }) => ({
  monthlyDues: many(monthlyDues),
  attendanceRecords: many(attendanceRecords),
}));

export const monthlyDuesRelations = relations(monthlyDues, ({ one }) => ({
  student: one(students, {
    fields: [monthlyDues.studentId],
    references: [students.id],
  }),
}));

export const attendanceRecordsRelations = relations(attendanceRecords, ({ one }) => ({
  student: one(students, {
    fields: [attendanceRecords.studentId],
    references: [students.id],
  }),
}));
