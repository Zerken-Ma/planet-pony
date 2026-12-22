from .base import BaseAdapter, APIError, iso, number


class PlatformAdapter(BaseAdapter):
    def _profile_from_web(self):
        data = self.client.get('/api/v1/tiktok/web/fetch_user_profile', {'uniqueId':self.handle})['data']
        info = data.get('userInfo', data)
        user, stats = info.get('user', {}), info.get('stats', {})
        return self._build(user, stats)

    def _profile_from_app(self):
        data = self.client.get('/api/v1/tiktok/app/v3/handler_user_profile',
                               {'unique_id': self.handle})['data']
        user = data.get('user', data)
        return self._build(user, data.get('stats') or user)

    @staticmethod
    def _build(user, stats):
        # The web route returns camelCase (secUid), the app route snake_case (sec_uid).
        sec = user.get('secUid') or user.get('sec_uid')
        if not sec:
            raise APIError('TikTok profile missing secUid')
        return dict(secUid=str(sec), display_name=user.get('nickname'),
                    url=None,
                    followers=number(stats.get('followerCount', stats.get('follower_count'))),
                    following=number(stats.get('followingCount', stats.get('following_count'))),
                    total_likes=number(stats.get('heartCount', stats.get('total_favorited'))),
                    video_count=number(stats.get('videoCount', stats.get('aweme_count'))))

    def fetch_profile(self):
        try:
            profile = self._profile_from_web()
        except APIError:
            # Some accounts only answer on the app route; retry there before failing.
            profile = self._profile_from_app()
        profile['url'] = f'https://www.tiktok.com/@{self.handle}'
        return profile

    def iter_posts(self, profile, cursor=None):
        def parse(p):
            d=p.get('data',{})
            if 'itemList' not in d:
                # Missing lists are terminal only with explicit, coherent empty-account evidence.
                statuses=[d[k] for k in ('statusCode','status_code') if k in d]
                more=[d[k] for k in ('hasMore','has_more') if k in d]
                video_count=profile.get('video_count')
                if (statuses and all(type(value) is int and value==0 for value in statuses)
                        and more and all(value is False for value in more)
                        and type(video_count) is int and video_count==0):
                    return [],None
                raise APIError('TikTok posts response missing itemList')
            result=[]
            for x in d['itemList']:
                s=x.get('stats',{})
                result.append(dict(platform_post_id=str(x['id']),url=f"https://www.tiktok.com/@{self.handle}/video/{x['id']}",title=x.get('desc'),published_at=iso(x.get('createTime')),duration_seconds=x.get('video',{}).get('duration'),views=number(s.get('playCount')),likes=number(s.get('diggCount')),comments_count=number(s.get('commentCount')),shares=number(s.get('shareCount')),saves=number(s.get('collectCount'))))
            nxt=d.get('cursor') if d.get('hasMore',d.get('has_more',False)) else None
            if d.get('hasMore',d.get('has_more',False)) and nxt is None:
                raise APIError('TikTok missing pagination cursor')
            return result,nxt
        def parse_app(payload):
            d = payload.get('data', {})
            items = d.get('aweme_list')
            if items is None:
                items = d.get('itemList')
            if items is None:
                status = d.get('status_code', d.get('statusCode'))
                if status == 0:
                    # Documented success with a null list == account has no videos.
                    return [], None
                raise APIError('TikTok app posts response missing list')
            if not items:
                return [], None
            result = []
            for x in items:
                stats = x.get('stats', {})
                pid = x.get('aweme_id', x.get('id'))
                result.append(dict(
                    platform_post_id=str(pid),
                    url=f"https://www.tiktok.com/@{self.handle}/video/{pid}",
                    title=x.get('desc'),
                    published_at=iso(x.get('create_time', x.get('createTime'))),
                    duration_seconds=(x.get('video') or {}).get('duration'),
                    views=number(stats.get('play_count', stats.get('playCount'))),
                    likes=number(stats.get('digg_count', stats.get('diggCount'))),
                    comments_count=number(stats.get('comment_count', stats.get('commentCount'))),
                    shares=number(stats.get('share_count', stats.get('shareCount'))),
                    saves=number(stats.get('collect_count', stats.get('collectCount')))))
            more = d.get('has_more', d.get('hasMore'))
            nxt = d.get('max_cursor', d.get('cursor')) if more else None
            if more and nxt is None:
                raise APIError('TikTok app missing pagination cursor')
            return result, nxt

        def pages_app(start_cursor=None):
            yield from self.pages('/api/v1/tiktok/app/v3/fetch_user_post_videos',
                                  {'sec_user_id': profile['secUid'], 'count': 20},
                                  parse_app, start_cursor, 'max_cursor')

        try:
            yield from self.pages('/api/v1/tiktok/web/fetch_user_post',
                                  {'secUid': profile['secUid'], 'count': 20}, parse, cursor)
        except APIError as exc:
            # Only a 400 from the web route, or its "no itemList" variant, is retried
            # on the app route; every other malformed payload keeps failing loudly.
            if exc.http_status != 400 and 'missing itemList' not in str(exc):
                raise
            try:
                fallback = list(pages_app(cursor))
            except Exception:  # noqa: BLE001 - keep the original, more useful error
                raise exc
            yield from fallback

            def parse_app(payload):
                d = payload.get('data', {})
                items = d.get('aweme_list')
                if items is None:
                    items = d.get('itemList')
                if items is None:
                    raise APIError('TikTok app posts response missing list')
                if not items:
                    return [], None
                result = []
                for x in items:
                    stats = x.get('stats', {})
                    pid = x.get('aweme_id', x.get('id'))
                    result.append(dict(
                        platform_post_id=str(pid),
                        url=f"https://www.tiktok.com/@{self.handle}/video/{pid}",
                        title=x.get('desc'),
                        published_at=iso(x.get('create_time', x.get('createTime'))),
                        duration_seconds=(x.get('video') or {}).get('duration'),
                        views=number(stats.get('play_count', stats.get('playCount'))),
                        likes=number(stats.get('digg_count', stats.get('diggCount'))),
                        comments_count=number(stats.get('comment_count', stats.get('commentCount'))),
                        shares=number(stats.get('share_count', stats.get('shareCount'))),
                        saves=number(stats.get('collect_count', stats.get('collectCount')))))
                more = d.get('has_more', d.get('hasMore'))
                nxt = d.get('max_cursor', d.get('cursor')) if more else None
                if more and nxt is None:
                    raise APIError('TikTok app missing pagination cursor')
                return result, nxt

            yield from self.pages('/api/v1/tiktok/app/v3/fetch_user_post_videos',
                                  {'sec_user_id': profile['secUid'], 'count': 20},
                                  parse_app, cursor, 'max_cursor')

    def iter_comments(self, post, cursor=None):
        def parse(p):
            d=p.get('data',{})
            if 'comments' not in d:
                raise APIError('TikTok comments missing')
            items=[dict(platform_comment_id=str(x['cid']),username=x.get('user',{}).get('unique_id'),text=x.get('text'),like_count=number(x.get('digg_count')),created_at=iso(x.get('create_time'))) for x in (d['comments'] or [])]
            nxt=d.get('cursor') if d.get('has_more',False) else None
            if d.get('has_more') and nxt is None:
                raise APIError('TikTok comments missing pagination cursor')
            return items,nxt
        yield from self.pages('/api/v1/tiktok/web/fetch_post_comment',{'aweme_id':post['platform_post_id'],'count':20},parse,cursor)
