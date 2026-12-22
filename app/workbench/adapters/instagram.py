from .base import BaseAdapter, APIError, iso, number, request_metadata


PROFILE_PATHS = (
    '/api/v1/instagram/v1/fetch_user_info_by_username_v3',
    '/api/v1/instagram/v1/fetch_user_info_by_username',
)


def _profile_user(data, depth=0):
    """Accept documented direct, data.user and data.data.user envelopes only."""
    if not isinstance(data, dict) or depth > 3:
        return None
    if data.get('status') is False or data.get('valid') is False:
        return None
    if data.get('pk') is not None or data.get('id') is not None:
        return data
    for name in ('user', 'data'):
        user = _profile_user(data.get(name), depth + 1)
        if user is not None:
            return user
    return None


def _count(user, direct, nested):
    value = number(user.get(direct))
    edge = user.get(nested)
    return value if value is not None else number(edge.get('count')) if isinstance(edge, dict) else None


def _fallback_allowed(exc):
    # Never fan auth/payment/rate-limit/local-budget errors out across routes.
    if exc.status in (401, 402, 403, 429) or exc.kind == 'local_budget' or str(exc).startswith('Trial request limit reached'):
        return False
    return (exc.kind in ('network', 'schema', 'upstream_no_user')
            or exc.status in (400, 404, 422)
            or isinstance(exc.status, int) and exc.status >= 500)


def _missing_marker(data):
    """A definitive 'account does not exist' answer vs an unusable envelope.

    Only the provider's explicit wording counts; an empty/ambiguous payload must
    stay 'unconfirmed' so it can never be silently excused as a dead account.
    """
    if not isinstance(data, dict):
        return None
    text = ' '.join(str(data.get(k) or '') for k in ('errorMessage', 'message', 'detail'))
    text = text.strip().lower()
    for marker in ('does not exist', 'not found', 'no user found', 'user not found',
                   'account is unavailable', '不存在'):
        if marker in text:
            return marker
    return None


class PlatformAdapter(BaseAdapter):
    def fetch_profile(self):
        # At most two routes, both publicly documented. HTTP retries remain
        # bounded by the shared client's per-account call budget.
        unconfirmed = None
        for index, path in enumerate(PROFILE_PATHS):
            try:
                payload = self.client.get(path, {'username': self.handle})
                u = _profile_user(payload.get('data'))
                metadata = request_metadata(payload, path, 200)
                if u is None:
                    marker = _missing_marker(payload.get('data'))
                    if marker:
                        raise APIError('Instagram account reports not found: ' + marker,
                                       kind='upstream_missing', **metadata)
                    raise APIError('Instagram provider returned no usable user; account status unconfirmed',
                                   kind='upstream_no_user', **metadata)
                uid = u.get('pk') if u.get('pk') is not None else u.get('id')
                if isinstance(uid, bool) or not str(uid).isdigit():
                    raise APIError('Instagram profile stable id invalid', kind='schema', **metadata)
                username = u.get('username')
                if username and str(username).casefold() != self.handle.casefold():
                    raise APIError('Instagram profile identity mismatch', kind='identity_mismatch', **metadata)
                self.profile_endpoint = path
                return dict(user_id=str(uid), display_name=u.get('full_name'),
                            url=f'https://www.instagram.com/{self.handle}/',
                            followers=_count(u, 'follower_count', 'edge_followed_by'),
                            following=_count(u, 'following_count', 'edge_follow'), total_likes=None,
                            video_count=_count(u, 'media_count', 'edge_owner_to_timeline_media'))
            except APIError as exc:
                if index + 1 == len(PROFILE_PATHS) or not _fallback_allowed(exc):
                    raise

    def iter_posts(self, profile, cursor=None):
        def parse(p):
            d=p.get('data',{})
            if isinstance(d.get('data'),dict):d=d['data']
            timeline=d.get('user',{}).get('edge_owner_to_timeline_media')
            returned=d.get('user',{}).get('id')
            if returned is not None and str(returned)!=str(profile['user_id']):
                raise APIError('Instagram account identity mismatch',kind='identity_mismatch')
            if not isinstance(timeline,dict) or not isinstance(timeline.get('edges'),list):
                raise APIError('Instagram response missing timeline; schema unsupported')
            out=[]
            for edge in timeline.get('edges',[]):
                x=edge['node']; captions=x.get('edge_media_to_caption',{}).get('edges',[])
                is_video=x.get('is_video') is True or x.get('__typename')=='GraphVideo'
                views=number(x.get('video_view_count')) if is_video else (0 if x.get('is_video') is False or x.get('__typename') in ('GraphImage','GraphSidecar') else None)
                out.append(dict(platform_post_id=str(x['id']),url=f"https://www.instagram.com/p/{x['shortcode']}/" if x.get('shortcode') else None,title=captions[0]['node'].get('text') if captions else None,published_at=iso(x.get('taken_at_timestamp')),duration_seconds=x.get('video_duration'),views=views,likes=number(x.get('edge_liked_by',{}).get('count')),comments_count=number(x.get('edge_media_to_comment',{}).get('count')),shares=None,saves=None))
            page=timeline.get('page_info',{})
            if not isinstance(page.get('has_next_page'),bool):
                raise APIError('Instagram pagination missing',kind='schema')
            nxt=page.get('end_cursor') if page.get('has_next_page') else None
            if page.get('has_next_page') and not nxt:
                raise APIError('Instagram missing end_cursor')
            return out,nxt
        yield from self.pages('/api/v1/instagram/v1/fetch_user_posts_v2',{'user_id':profile['user_id'],'count':50},parse,cursor,'end_cursor')

    def iter_comments(self, post, cursor=None):
        def parse(p):
            d=p.get('data',{})
            if 'comments' not in d:
                raise APIError('Instagram response missing comments')
            out=[dict(platform_comment_id=str(x['pk']),username=x.get('user',{}).get('username'),text=x.get('text'),like_count=number(x.get('comment_like_count')),created_at=iso(x.get('created_at_utc',x.get('created_at')))) for x in d['comments']]
            nxt=d.get('next_min_id',d.get('next_max_id')) if d.get('has_more_comments',False) else None
            if d.get('has_more_comments') and not nxt:
                raise APIError('Instagram comments pagination unsupported')
            return out,nxt
        from urllib.parse import urlparse
        parts=[p for p in urlparse(post.get('url') or '').path.split('/') if p]
        if len(parts)<2 or parts[0] not in ('p','reel','reels'):raise APIError('Instagram comment request needs post shortcode URL')
        yield from self.pages('/api/v1/instagram/v3/get_post_comments',{'code':parts[1],'sort_order':'popular'},parse,cursor,'min_id')
