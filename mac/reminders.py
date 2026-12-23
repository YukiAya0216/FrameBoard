"""Deliver one system notification from the Mac worker, including when the page is closed."""
import subprocess
from media import BASE, DATA, read, write
HELPER=BASE.parents[2]/'MacOS'/'FrameBoard'
PREF=DATA/'通知设置.json'

def report(action,*args):
    if not HELPER.exists():return 'test'
    try:
        r=subprocess.run([str(HELPER),'--notify-'+action,*args],timeout=95 if action=='enable' else 10,
                         stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
        value=r.stdout.strip()
        return value if value in ('ask','enabled','denied','sent','timeout') else 'error'
    except (OSError,subprocess.TimeoutExpired):return 'error'

def configure(action):
    if action=='off':
        write(PREF,{'enabled':False})
        return {'status':'off'}
    if action=='enable':
        write(PREF,{'enabled':True})
        return {'status':report('enable')}
    if action=='auto':
        if not read(PREF,{}).get('enabled',True):return {'status':'off'}
        status=report('status')
        return {'status':report('enable') if status=='ask' else status}
    if action!='status':raise ValueError('不支持此通知选项')
    if not read(PREF,{}).get('enabled',True):return {'status':'off'}
    return {'status':report('status')}

def deliver(folder,job):
    note=read(folder/'审片单.json')[0]
    title=f"{note['project']} · {note['version']}"[:72]
    applied=job.get('applied',0)
    n=len(job['notes'])
    if job['state']=='failed':body='本次处理失败，批注已保留。打开帧记查看原因。'
    elif job['state']=='cancelled':body='任务已停止，原批注已保留。'
    elif job.get('newVersion'):
        body=f"{job['newVersion']} 已就绪，已落实 {applied}/{n} 条批注。请打开新版验收。"
        if n>applied:body+=f"另有 {n-applied} 条需要补充。"
    else:body=f"有 {n} 条批注需要补充，本次没有生成新版。"
    if read(PREF,{}).get('enabled',True):
        status=report('send',job['id'],title,body)
    else:status='off'
    write(folder/'通知.json',dict(title=title,body=body,status=status))
