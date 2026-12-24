DROP POLICY "Users can view their own threads" ON public.threads;
DROP POLICY "Users can create their own threads" ON public.threads;
DROP POLICY "Users can update their own threads" ON public.threads;
DROP POLICY "Users can delete their own threads" ON public.threads;
CREATE POLICY "Users can view their own threads" ON public.threads FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "Users can create their own threads" ON public.threads FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "Users can update their own threads" ON public.threads FOR UPDATE TO authenticated USING ((select auth.uid()) = user_id) WITH CHECK ((select auth.uid()) = user_id);
CREATE POLICY "Users can delete their own threads" ON public.threads FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

DROP POLICY "Users can view their own messages" ON public.messages;
DROP POLICY "Users can create their own messages" ON public.messages;
DROP POLICY "Users can delete their own messages" ON public.messages;
CREATE POLICY "Users can view their own messages" ON public.messages FOR SELECT TO authenticated USING ((select auth.uid()) = user_id AND EXISTS (SELECT 1 FROM public.threads WHERE threads.id = messages.thread_id AND threads.user_id = (select auth.uid())));
CREATE POLICY "Users can create their own messages" ON public.messages FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = user_id AND EXISTS (SELECT 1 FROM public.threads WHERE threads.id = messages.thread_id AND threads.user_id = (select auth.uid())));
CREATE POLICY "Users can delete their own messages" ON public.messages FOR DELETE TO authenticated USING ((select auth.uid()) = user_id AND EXISTS (SELECT 1 FROM public.threads WHERE threads.id = messages.thread_id AND threads.user_id = (select auth.uid())));

DROP POLICY "Users can view their own subscription" ON public.subscriptions;
CREATE POLICY "Users can view their own subscription" ON public.subscriptions FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);

DROP POLICY "Users can view their own profile" ON public.profiles;
DROP POLICY "Users can create their own profile" ON public.profiles;
DROP POLICY "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can view their own profile" ON public.profiles FOR SELECT TO authenticated USING ((select auth.uid()) = id);
CREATE POLICY "Users can create their own profile" ON public.profiles FOR INSERT TO authenticated WITH CHECK ((select auth.uid()) = id);
CREATE POLICY "Users can update their own profile" ON public.profiles FOR UPDATE TO authenticated USING ((select auth.uid()) = id) WITH CHECK ((select auth.uid()) = id);

DROP POLICY "Users can view their own videos" ON public.videos;
DROP POLICY "Users can delete their own videos" ON public.videos;
CREATE POLICY "Users can view their own videos" ON public.videos FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE POLICY "Users can delete their own videos" ON public.videos FOR DELETE TO authenticated USING ((select auth.uid()) = user_id);

DROP POLICY "Users can view their own video scenes" ON public.video_scenes;
CREATE POLICY "Users can view their own video scenes" ON public.video_scenes FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO service_role;
REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO service_role;