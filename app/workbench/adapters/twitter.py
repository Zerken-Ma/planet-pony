"""X/Twitter adapter; route availability is documented but requires account probe before allowlisting."""
from .base import BaseAdapter,APIError,iso,number
from datetime import datetime
from .youtube import exact_count

def _views(item):
 for field in ('view_count','views','viewCount'):
  value=item.get(field)
  if isinstance(value,dict):value=value.get('count')
  count=exact_count(value)
  if count is not None:return count
 return None

def timestamp(value):
 result=iso(value)
 if result is not None:return result
 try:return datetime.strptime(value,'%a %b %d %H:%M:%S %z %Y').isoformat()
 except (ValueError,TypeError):return None
class PlatformAdapter(BaseAdapter):
 def fetch_profile(self):
  # The daily driver owns retries: one profile attempt per account and round.
  d=self.client.get('/api/v1/twitter/web/fetch_user_profile',{'screen_name':self.handle}).get('data',{})
  u=d.get('user',d); rid=u.get('rest_id',u.get('id_str',u.get('id')))
  if str(u.get('status','')).lower()=='suspended':raise APIError('X account suspended',kind='suspended')
  if not rid: raise APIError('X profile missing stable user id')
  self.rest_id=str(rid)
  return dict(user_id=self.rest_id,display_name=u.get('name'),url=f'https://x.com/{self.handle}',followers=number(u.get('followers_count',u.get('sub_count'))),following=number(u.get('friends_count',u.get('friends'))),total_likes=None,video_count=number(u.get('statuses_count')))
 def iter_posts(self,profile,cursor=None):
  def parse(p):
   d=p.get('data',{});items=d.get('tweets',d.get('items',d.get('timeline')))
   if not isinstance(items,list):raise APIError('X user posts response missing list; schema unsupported')
   out=[]
   owner_rid=str((profile or {}).get('user_id') or '')
   for x in items:
    ident=x.get('tweet_id',x.get('id_str',x.get('id'))); text=x.get('text',x.get('full_text'));u=x.get('user',{})
    author=x.get('author') or {}
    sn=str(author.get('screen_name') or '').lower()
    rid=str(author.get('rest_id') or author.get('id_str') or author.get('id') or '')
    # The posts route belongs to the requested account, but the timeline items
    # may omit author.screen_name (observed null while rest_id stays populated).
    # Accept the item when screen_name matches, or when the author rest_id equals
    # the profile's user_id, or when no ownership signal is available at all.
    if not ident:continue
    if sn and sn!=self.handle.lower():continue
    if sn:pass
    elif rid and owner_rid and rid!=owner_rid:continue
    out.append(dict(platform_post_id=str(ident),url=f'https://x.com/{self.handle}/status/{ident}',title=text,published_at=timestamp(x.get('created_at')),duration_seconds=None,views=_views(x),likes=number(x.get('favorite_count',x.get('like_count',x.get('favorites')))),comments_count=number(x.get('reply_count',x.get('replies'))),shares=number(x.get('retweet_count',x.get('retweets'))),saves=number(x.get('bookmark_count',x.get('bookmarks')))))
   # An empty timeline page is the end even though the API keeps returning a cursor.
   return out,(d.get('cursor',d.get('next_cursor')) if items else None)
  yield from self.pages('/api/v1/twitter/web/fetch_user_post_tweet',{'screen_name':self.handle},parse,cursor,'cursor')
 def iter_comments(self,post,cursor=None):
  def parse(p):
   d=p.get('data',{});items=d.get('comments',d.get('items'))
   if not isinstance(items,list):raise APIError('X comments response missing list; schema unsupported')
   out=[]
   for x in items:
    ident=x.get('id_str',x.get('comment_id',x.get('id')))
    if not ident:continue
    out.append(dict(platform_comment_id=str(ident),username=(x.get('user') or {}).get('screen_name',x.get('username')),text=x.get('text'),like_count=number(x.get('like_count',x.get('favorite_count'))),created_at=timestamp(x.get('created_at'))))
   return out,d.get('cursor',d.get('next_cursor'))
  yield from self.pages('/api/v1/twitter/web/fetch_post_comments',{'tweet_id':post['platform_post_id']},parse,cursor,'cursor')
