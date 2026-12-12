import { createTransport, Transporter } from 'nodemailer';
import { env } from '../config/env';
import { logger } from './logger';

let transporter: Transporter | undefined;

const getTransporter = () => {
  if (!transporter && env.SMTP_HOST) {
    transporter = createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
  }
  return transporter;
};

// Without SMTP settings (local development) the email is printed instead,
// so the reset flow can be tested without a real mail server.
export const sendMail = async (to: string, subject: string, text: string) => {
  const mailer = getTransporter();
  if (!mailer) {
    logger.info({ to, subject }, `[dev email]\n${text}`);
    return;
  }
  await mailer.sendMail({ from: env.MAIL_FROM, to, subject, text });
};
