import { Response } from 'express';
import { AuthRequest, currentUser } from '../../middleware/auth';
import * as messageService from './message.service';

export const list = async (req: AuthRequest<{ conversationId: string }>, res: Response) => {
  const messages = await messageService.getMessages(
    req.params.conversationId,
    currentUser(req).id,
    {
      limit: typeof req.query.limit === 'string' ? req.query.limit : undefined,
      before: typeof req.query.before === 'string' ? req.query.before : undefined,
    },
  );
  res.json(messages);
};
