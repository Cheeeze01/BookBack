/* Session cookies are HttpOnly; passwords and tokens are never stored by JavaScript. */
window.ChaekdamAuth={
  user:null,
  async request(path,options={}){
    const {timeout=15000,...requestOptions}=options;
    let response;
    try{response=await fetch((window.STARBOOK_CONFIG.apiBase||'')+path,{...requestOptions,credentials:'include',cache:'no-store',headers:{'Content-Type':'application/json',...requestOptions.headers},signal:AbortSignal.timeout(timeout)})}
    catch{throw Error('로그인 서버에 연결하지 못했어요. 서버를 실행한 뒤 다시 시도해 주세요.')}
    let data;try{data=await response.json()}catch{throw Error('로그인에는 책가방 서버가 필요해요. 실행 안내를 확인해 주세요.')}
    if(!response.ok){const error=Error(typeof data.detail==='string'?data.detail:'입력 내용을 확인해 주세요.');error.status=response.status;error.data=data;throw error;}
    return data;
  },
  async refresh(){const data=await this.request('/api/auth/me');this.user=data.user;return this.user},
  async login(username,password){const data=await this.request('/api/auth/login',{method:'POST',body:JSON.stringify({username,password})});this.user=data.user;return this.user},
  async signup(username,password,nickname){const data=await this.request('/api/auth/signup',{method:'POST',body:JSON.stringify({username,password,nickname})});this.user=data.user;return this.user},
  async logout(){await this.request('/api/auth/logout',{method:'POST',body:'{}'});this.user=null},
  async shelf(){return (await this.request('/api/me/shelf')).book_ids},
  async remove(id){return this.request('/api/me/shelf/'+encodeURIComponent(id),{method:'DELETE'})},
  async add(id){return this.request('/api/me/shelf/'+encodeURIComponent(id),{method:'POST',body:'{}'})}
};
