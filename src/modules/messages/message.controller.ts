import { Response } from 'express';
import { AuthRequest, currentUser } from '../../middleware/auth';
import { ListMessagesQuery } from './message.schemas';
import * as messageService from './message.service';

export const list = async (req: AuthRequest<{ conversationId: string }>, res: Response) => {
  const messages = await messageService.getMessages(
    req.params.conversationId,
    currentUser(req).id,
    req.query as unknown as ListMessagesQuery, // already parsed by validate()
  );
  res.json(messages);
};
