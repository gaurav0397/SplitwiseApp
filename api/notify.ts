import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

interface NotifyRequestBody {
  groupSlug?: unknown;
  title?: unknown;
  body?: unknown;
  url?: unknown;
  excludeMemberId?: unknown;
}

interface ServerlessRequest {
  method?: string;
  body?: unknown;
}

interface ServerlessResponse {
  status: (code: number) => ServerlessResponse;
  json: (data: unknown) => void;
}

function getAdminApp() {
  const existing = getApps();
  if (existing.length > 0) {
    return existing[0];
  }

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error(
      'Missing FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, or FIREBASE_PRIVATE_KEY environment variables.',
    );
  }

  return initializeApp({
    credential: cert({
      projectId,
      clientEmail,
      privateKey,
    }),
  });
}

const STALE_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

export default async function handler(
  req: ServerlessRequest,
  res: ServerlessResponse,
): Promise<void> {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  let parsedBody: NotifyRequestBody = {};
  if (typeof req.body === 'string') {
    try {
      parsedBody = JSON.parse(req.body) as NotifyRequestBody;
    } catch {
      res.status(400).json({ error: 'Invalid JSON request body' });
      return;
    }
  } else if (req.body && typeof req.body === 'object') {
    parsedBody = req.body as NotifyRequestBody;
  }

  const groupSlug =
    typeof parsedBody.groupSlug === 'string' ? parsedBody.groupSlug.trim() : '';
  const title =
    typeof parsedBody.title === 'string' ? parsedBody.title.trim() : '';
  const body =
    typeof parsedBody.body === 'string' ? parsedBody.body.trim() : '';
  const url =
    typeof parsedBody.url === 'string' && parsedBody.url.trim()
      ? parsedBody.url.trim()
      : `/g/${groupSlug}`;
  const excludeMemberId =
    typeof parsedBody.excludeMemberId === 'string'
      ? parsedBody.excludeMemberId.trim()
      : '';

  if (!groupSlug || !title || !body) {
    res.status(400).json({
      error: 'groupSlug, title, and body are required.',
    });
    return;
  }

  try {
    const app = getAdminApp();
    const db = getFirestore(app);
    const messaging = getMessaging(app);

    const tokensSnap = await db
      .collection('groups')
      .doc(groupSlug)
      .collection('tokens')
      .get();

    if (tokensSnap.empty) {
      res.status(200).json({ sent: 0, cleaned: 0 });
      return;
    }

    const targets: Array<{
      token: string;
      ref: FirebaseFirestore.DocumentReference;
    }> = [];
    const seenTokens = new Set<string>();

    for (const docSnap of tokensSnap.docs) {
      const data = docSnap.data();
      const token = typeof data.token === 'string' ? data.token.trim() : '';
      const memberId =
        typeof data.memberId === 'string' ? data.memberId.trim() : '';

      if (!token) continue;
      if (excludeMemberId && memberId === excludeMemberId) continue;
      if (seenTokens.has(token)) continue;

      seenTokens.add(token);
      targets.push({ token, ref: docSnap.ref });
    }

    if (targets.length === 0) {
      res.status(200).json({ sent: 0, cleaned: 0 });
      return;
    }

    const multicastResponse = await messaging.sendEachForMulticast({
      tokens: targets.map((t) => t.token),
      notification: { title, body },
      data: { url, title, body },
      webpush: {
        fcmOptions: {
          link: url,
        },
      },
    });

    const staleRefs: FirebaseFirestore.DocumentReference[] = [];
    multicastResponse.responses.forEach((sendResult, index) => {
      if (
        !sendResult.success &&
        sendResult.error &&
        STALE_TOKEN_CODES.has(sendResult.error.code)
      ) {
        staleRefs.push(targets[index].ref);
      }
    });

    if (staleRefs.length > 0) {
      const batch = db.batch();
      for (const ref of staleRefs) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    res.status(200).json({
      sent: multicastResponse.successCount,
      failed: multicastResponse.failureCount,
      cleaned: staleRefs.length,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Failed to send push notification.';
    res.status(500).json({ error: message });
  }
}
