// A staff workspace entry that forgets the other-host refusal: it answers at every address.
export default (
  req: { url?: string },
  res: { statusCode: number; end: (text: string) => void },
) => {
  res.statusCode = req.url === '/api/health' ? 200 : 404;
  res.end('{"ok":true}');
};
