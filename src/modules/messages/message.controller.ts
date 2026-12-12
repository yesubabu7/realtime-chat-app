import { Response } from 'express';
import { AppError } from '../../common/AppError';
import { AuthRequest, currentUser } from '../../middleware/auth';
import { getConversationForMember } from '../conversations/conversation.service';
import { saveAttachment } from '../uploads/upload.service';
import { ListMessagesQuery } from './message.schemas';
import * as messageService from './message.service';

// REST versions of the message actions. The React app uses Socket.IO for
// these; REST is what Swagger, tests and other clients (mobile, bots) use.
// Both paths call the same service functions.

type ConvReq = AuthRequest<{ conversationId: string }>;
type MsgReq = AuthRequest<{ conversationId: string; messageId: string }>;

export const list = async (req: ConvReq, res: Response) => {
  const messages = await messageService.getMessages(
    req.params.conversationId,
    currentUser(req).id,
    req.query as unknown as ListMessagesQuery, // already parsed by validate()
  );
  res.json(messages);
};

export const send = async (req: ConvReq, res: Response) => {
  const message = await messageService.sendMessage(currentUser(req), {
    conversationId: req.params.conversationId,
    ...req.body,
  });
  res.status(201).json(message);
};

export const edit = async (req: MsgReq, res: Response) => {
  const { conversationId, messageId } = req.params;
  res.json(
    await messageService.editMessage(currentUser(req), conversationId, messageId, req.body.text),
  );
};

export const remove = async (req: MsgReq, res: Response) => {
  const { conversationId, messageId } = req.params;
  await messageService.deleteMessage(currentUser(req), conversationId, messageId);
  res.status(204).end();
};

export const react = async (req: MsgReq, res: Response) => {
  const { conversationId, messageId } = req.params;
  res.json(
    await messageService.reactToMessage(
      currentUser(req),
      conversationId,
      messageId,
      req.body.emoji,
    ),
  );
};

export const pin = async (req: MsgReq, res: Response) => {
  const { conversationId, messageId } = req.params;
  res.json(await messageService.pinMessage(currentUser(req), conversationId, messageId));
};

export const unpin = async (req: MsgReq, res: Response) => {
  const { conversationId, messageId } = req.params;
  res.json(await messageService.unpinMessage(currentUser(req), conversationId, messageId));
};

export const receipt = async (req: MsgReq, res: Response) => {
  const { conversationId, messageId } = req.params;
  // The socket path checks membership by room; REST checks it here.
  await getConversationForMember(conversationId, currentUser(req).id);
  await messageService.markReceipt(currentUser(req).id, conversationId, messageId, req.body.kind);
  res.status(204).end();
};

export const uploadAttachment = async (req: ConvReq, res: Response) => {
  if (!req.file) throw AppError.badRequest('No file uploaded (field name: "file")');
  res
    .status(201)
    .json(await saveAttachment(currentUser(req).id, req.params.conversationId, req.file));
};
